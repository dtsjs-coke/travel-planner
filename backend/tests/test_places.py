import asyncio
import datetime as dt
import json
import threading
import unittest
from types import SimpleNamespace
from unittest import mock

from tests import support  # noqa: I001  (app보다 먼저)

import httpx
from sqlmodel import Session

from app.config import settings
from app.db import engine
from app.services import google_places, usage


class FakeGoogle:
    """`httpx.AsyncHTTPTransport`를 바꿔 끼워 실제 요청 본문을 기록한다."""

    def __init__(self, handler=None):
        self.requests: list[httpx.Request] = []
        self.handler = handler or (lambda body: httpx.Response(200, json={"places": []}))

    def bodies(self) -> list[dict]:
        return [json.loads(r.content) for r in self.requests]

    def __enter__(self):
        async def handle(_transport, request):
            self.requests.append(request)
            return self.handler(json.loads(request.content or b"{}"))

        self.patches = [
            mock.patch.object(httpx.AsyncHTTPTransport, "handle_async_request", handle),
            mock.patch.object(settings, "google_places_server_key", "test-key"),
        ]
        for patch in self.patches:
            patch.start()
        return self

    def __exit__(self, *exc):
        for patch in reversed(self.patches):
            patch.stop()


class ExistingCallTest(unittest.TestCase):
    def test_ai_suggestion_nearby_body_is_unchanged(self):
        with FakeGoogle() as google:
            asyncio.run(
                google_places.search_nearby(
                    34.5, 135.5, included_types=["lodging"], radius_m=99_999, language_code="ko"
                )
            )
            asyncio.run(google_places.search_nearby(1, 2, included_types=["lodging"]))
        circle = lambda lat, lng, r: {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": r}}  # noqa: E731
        first, second = google.bodies()
        self.assertEqual(
            first,
            {
                "includedTypes": ["lodging"],
                "rankPreference": "POPULARITY",
                "locationRestriction": circle(34.5, 135.5, 50_000.0),
                "languageCode": "ko",
            },
        )
        self.assertEqual(list(first), ["includedTypes", "rankPreference", "locationRestriction", "languageCode"])
        self.assertEqual(
            second,
            {
                "includedTypes": ["lodging"],
                "rankPreference": "POPULARITY",
                "locationRestriction": circle(1, 2, 5_000.0),
            },
        )


def google_place(place_id, lat=34.69, lng=135.5, name=None):
    return {
        "id": place_id,
        "displayName": {"text": name or place_id},
        "formattedAddress": "주소",
        "location": {"latitude": lat, "longitude": lng},
        "primaryTypeDisplayName": {"text": "성"},
    }


def kind_of(body: dict) -> str:
    if "includedPrimaryTypes" not in body:
        return "heritage"
    first = body["includedPrimaryTypes"][0]
    return {"museum": "museum", "park": "park", "market": "market", "lake": "nature", "tourist_attraction": "sight"}[first]


class NearbyTest(support.ApiTestCase):
    def nearby(self, **body):
        return self.client.post("/api/places/nearby", json={"lat": 34.6937, "lng": 135.5023, **body})

    def test_request_bodies(self):
        with FakeGoogle() as google:
            self.ok(self.nearby(radius_m=3000))
        self.assertEqual(len(google.requests), 6)
        for request, body in zip(google.requests, google.bodies()):
            self.assertEqual(request.headers["x-goog-fieldmask"], google_places.SEARCH_FIELD_MASK)
            self.assertEqual(
                (body["maxResultCount"], body["rankPreference"], body["languageCode"]), (20, "POPULARITY", "ko")
            )
            self.assertEqual(body["locationRestriction"]["circle"]["radius"], 3000)
        heritage = next(b for b in google.bodies() if kind_of(b) == "heritage")
        self.assertIn("castle", heritage["includedTypes"])
        self.assertIn("restaurant", heritage["excludedPrimaryTypes"])
        self.assertNotIn("includedPrimaryTypes", heritage)
        market = next(b for b in google.bodies() if kind_of(b) == "market")
        self.assertEqual(market["includedPrimaryTypes"], ["market", "farmers_market", "flea_market"])
        self.assertIn("discount_store", market["excludedTypes"])
        self.assertEqual(market["excludedPrimaryTypes"], ["grocery_store"])
        sight = next(b for b in google.bodies() if kind_of(b) == "sight")
        self.assertEqual(sight["includedTypes"], ["tourist_attraction"])

    def test_dedupe_truncated_and_partial_failure(self):
        def handler(body):
            key = kind_of(body)
            if key == "park":
                return httpx.Response(500, text="secret google body")
            if key == "heritage":
                return httpx.Response(200, json={"places": [google_place(f"h{i}") for i in range(19)] + [google_place("shared")]})
            if key in ("museum", "sight"):
                return httpx.Response(200, json={"places": [google_place("shared", 34.6873, 135.5259)]})
            return httpx.Response(200, json={"places": []})

        with FakeGoogle(handler):
            result = self.ok(self.nearby())
        self.assertEqual(result["failed_categories"], ["park"])
        groups = {g["category_key"]: g for g in result["groups"]}
        self.assertEqual(list(groups), ["heritage", "museum", "market", "nature", "sight"])
        self.assertTrue(groups["heritage"]["truncated"])
        self.assertFalse(groups["museum"]["truncated"])
        self.assertEqual(len(groups["heritage"]["places"]), 19)
        self.assertEqual(groups["sight"]["places"], [])
        shared = groups["museum"]["places"][0]
        self.assertEqual((shared["source"], shared["type_label"]), ("google_places", "성"))
        self.assertTrue(2000 < shared["distance_m"] < 2500, shared["distance_m"])
        self.assertEqual(result["usage"], {"used_today": 6, "limit_per_day": 120})
        self.assertNotIn("secret", json.dumps(result))

    def test_all_failed_still_counts(self):
        with FakeGoogle(lambda body: httpx.Response(500, text="secret google body")):
            response = self.nearby(categories=["park", "park", "museum"])
        self.error(response, 502, "places_failed")
        self.assertNotIn("secret", response.text)
        with Session(engine) as db:
            self.assertEqual(usage.used_today(db, "nearby"), 2)

    def test_limit_makes_no_external_call(self):
        with mock.patch.dict(usage.DAILY_CAPS, {"nearby": 7}), FakeGoogle() as google:
            self.ok(self.nearby())
            body = self.error(self.nearby(categories=["park", "museum"]), 429, "daily_limit_reached")
            self.assertEqual(len(google.requests), 6)
            self.ok(self.nearby(categories=["park"]))
        self.assertTrue(body["reset_at"].endswith("T15:00:00Z"), body)

    def test_validation_and_missing_key(self):
        for bad in ({"radius_m": 299}, {"radius_m": 50001}, {"lat": 91}, {"categories": []}, {"categories": ["x"]}):
            self.assertEqual(self.nearby(**bad).status_code, 422, bad)
        self.assertEqual(self.nearby().status_code, 503)
        with Session(engine) as db:
            self.assertEqual(usage.used_today(db, "nearby"), 0)

    def test_text_search_has_its_own_cap(self):
        with mock.patch.dict(usage.DAILY_CAPS, {"places_text": 1}), FakeGoogle() as google:
            self.ok(self.client.get("/api/places/search", params={"query": "오사카"}))
            response = self.client.get("/api/places/search", params={"query": "오사카"})
        self.error(response, 429, "daily_limit_reached")
        self.assertEqual(len(google.requests), 1)


def hit_place(place_id, name, types=(), lat=34.69, lng=135.5, address="일본 오사카"):
    place = google_place(place_id, lat, lng, name)
    place.update(types=list(types), formattedAddress=address)
    return place


class NearbyFilterTest(support.ApiTestCase):
    LAKE = ["lake", "natural_feature", "establishment"]
    SPOT = ["scenic_spot", "point_of_interest", "establishment"]

    def search(self, places):
        handler = lambda body: httpx.Response(200, json={"places": places})  # noqa: E731
        body = {"lat": 34.69, "lng": 135.5, "radius_m": 3000, "categories": ["nature"]}
        with FakeGoogle(handler):
            group = self.ok(self.client.post("/api/places/nearby", json=body))["groups"][0]
        return group, [p["name"] for p in group["places"]]

    def test_addresses_and_areas_are_dropped(self):
        junk = ["1", "557-0062", "〒557-0062", "--", "2 조메", "2조메", "2-chome", "2-chōme-7", "二丁目", "３丁目"]
        places = [hit_place(f"j{i}", name, self.LAKE) for i, name in enumerate(junk)]
        places += [
            hit_place("town", "오사카조", self.LAKE, address="오사카조 주오구 오사카시 540-0002 일본"),
            hit_place("admin", "난바", ["sublocality", "political"]),
            hit_place("road", "미도스지", ["route"]),
            hit_place("island", "혼슈", ["island", "natural_feature"], lat=36.17, lng=138.04),
        ]
        self.assertEqual(self.search(places)[1], [])

    def test_real_names_stay(self):
        names = ["1928 빌딩", "21세기 미술관", "하루카스 300", "2丁目劇場", "아시노 호수"]
        places = [hit_place(f"r{i}", name, self.SPOT, lat=34.69 + i * 0.002) for i, name in enumerate(names)]
        places += [
            hit_place("lake", "안동호", self.LAKE, address="대한민국 경상북도 안동시"),
            hit_place("poi", "센고쿠하라", self.SPOT, address="센고쿠하라 하코네마치"),
            hit_place("town", "신세카이", ["political", "tourist_attraction"]),
            hit_place("edge", "원 바로 밖 호수", self.LAKE, lat=34.73),
            hit_place("biwa", "비와호", self.LAKE, lat=35.25, lng=136.08),  # 중심이 먼 큰 호수
        ]
        self.assertEqual(self.search(places)[1], names + ["안동호", "센고쿠하라", "신세카이", "원 바로 밖 호수", "비와호"])

    def test_near_duplicates_merge_but_truncated_counts_raw_results(self):
        places = [hit_place(f"d{i}", "폭포", self.SPOT, lat=34.69 + i * 0.00005) for i in range(19)]
        places.append(hit_place("far", "폭포", self.SPOT, lat=34.70))
        group, names = self.search(places)
        self.assertEqual([p["place_id"] for p in group["places"]], ["d0", "far"])
        self.assertTrue(group["truncated"])
        self.assertFalse(self.search(places[:19])[0]["truncated"])


class UsageTest(support.ApiTestCase):
    def test_concurrent_reserve_never_exceeds_cap(self):
        results, barrier = [], threading.Barrier(40)

        def work():
            barrier.wait()
            with Session(engine) as db:
                results.append(usage.reserve(db, "nearby", 1, 25))

        threads = [threading.Thread(target=work) for _ in range(40)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual((len(results), sum(results)), (40, 25))
        with Session(engine) as db:
            self.assertEqual(usage.used_today(db, "nearby"), 25)

    def test_row_made_by_another_request_is_not_a_false_limit(self):
        """UPDATE와 SELECT 사이에 다른 요청이 첫 행을 만들어도 자리가 있으면 통과한다."""
        with Session(engine) as db:
            real, calls = db.exec, []

            def racing(statement, *args, **kwargs):
                result = real(statement, *args, **kwargs)
                calls.append(statement)
                if len(calls) == 1:
                    db.rollback()
                    with Session(engine) as other:
                        usage.reserve(other, "nearby", 1, 5)
                return result

            with mock.patch.object(db, "exec", racing):
                self.assertTrue(usage.reserve(db, "nearby", 2, 5))
            self.assertEqual(usage.used_today(db, "nearby"), 3)

    def test_day_is_korean_time(self):
        clock = SimpleNamespace(utcnow=lambda: dt.datetime(2026, 10, 1, 15, 30), combine=dt.datetime.combine)
        fake = SimpleNamespace(datetime=clock, timedelta=dt.timedelta, date=dt.date, time=dt.time)
        with mock.patch("app.services.usage.dt", fake):
            self.assertEqual(usage.today(), dt.date(2026, 10, 2))
            self.assertEqual(usage.reset_at(), dt.datetime(2026, 10, 2, 15, 0))


class ResolveLinkTest(support.ApiTestCase):
    SHORT = "https://maps.app.goo.gl/AbC"
    PIN = "https://www.google.com/maps/place/%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1/@34.6,135.4,15z/data=!3d34.6873!4d135.5259"

    def setUp(self):
        super().setUp()
        self.visited: list[str] = []
        self.sent: list[httpx.Request] = []
        self.redirects: dict[str, str] = {}

        async def handle(_transport, request):
            url = str(request.url)
            if request.url.host == "places.googleapis.com":
                return httpx.Response(200, json={"places": [google_place(f"c{i}") for i in range(7)]})
            self.visited.append(url)
            self.sent.append(request)
            if url in self.redirects:
                return httpx.Response(302, headers={"location": self.redirects[url], "set-cookie": "a=1"})
            return httpx.Response(200, text="page")

        patcher = mock.patch.object(httpx.AsyncHTTPTransport, "handle_async_request", handle)
        patcher.start()
        self.addCleanup(patcher.stop)

    def resolve(self, url):
        return self.client.post("/api/places/resolve-link", json={"url": url})

    def assert_no_result(self, result):
        self.assertEqual((result["lat"], result["lng"], result["precision"], result["candidates"]), (None, None, None, []))

    def test_disallowed_addresses_are_rejected_without_a_request(self):
        for url in (
            "http://maps.app.goo.gl/AbC",
            "https://maps.app.goo.gl:8443/AbC",
            "https://maps.app.goo.gl:80/AbC",
            "https://google.com.example.com/maps",
            "https://maps.app.goo.gl.evil.com/AbC",
            "https://example.com/maps",
            "https://user@maps.app.goo.gl/AbC",
            "https://user:pw@www.google.com/maps",
            "https://@www.google.com/maps",
            "https://maps.google.com@127.0.0.1/",
            "https://127.0.0.1/maps",
            "https://169.254.169.254/maps",
            "https://[::1]/maps",
            "https://www.google.com\\@evil.com/maps",
            "https://www.google.com./maps",
            "https://www.google.com/url?q=http://evil.com",
            "https://www.google.com/mapsx",
            "https://www.google.com/maps/../url?q=x",
            "https://www.google.com/maps/%2e%2e/url?q=x",
            "https://goo.gl/abc",
            "https://google.co.kr/maps",
            "https://maps.app.goo.gl:abc/x",
            "ftp://maps.google.com/",
            "javascript:alert(1)",
            "maps.app.goo.gl/AbC",
            "https://maps.app.goo.gl/a b",
        ):
            with self.subTest(url=url):
                self.error(self.resolve(url), 422, "unsupported_link")
        self.assertEqual(self.visited, [])

    def test_allowed_hosts(self):
        for url in (
            "https://maps.app.goo.gl/x",
            "https://goo.gl/maps/x",
            "https://maps.google.com/?cid=1",
            "https://www.google.com/maps",
            "https://google.com/maps/x",
            "https://www.google.co.kr/maps/x",
            "https://MAPS.APP.GOO.GL:443/x",
        ):
            with self.subTest(url=url):
                self.assert_no_result(self.ok(self.resolve(url)))

    def test_redirects_to_forbidden_places_are_not_followed(self):
        for target in (
            "http://127.0.0.1/admin",
            "https://127.0.0.1/maps",
            "https://10.0.0.1/maps?q=1,2",
            "https://metadata.internal/latest?q=1,2",
            "http://www.google.com/maps?q=1,2",
            "https://google.com.example.com/maps?q=1,2",
            "https://user@www.google.com/maps?q=1,2",
            "https://www.google.com:8080/maps?q=1,2",
            "//evil.com/maps?q=1,2",
            "https://consent.google.com/ml?continue=x",
        ):
            with self.subTest(target=target):
                self.visited.clear()
                self.redirects = {self.SHORT: target}
                self.assert_no_result(self.ok(self.resolve(self.SHORT)))
                self.assertEqual(self.visited, [self.SHORT])

    def test_at_most_four_redirects(self):
        hops = [f"https://maps.app.goo.gl/{i}" for i in range(8)]
        self.redirects = dict(zip(hops, hops[1:]))
        self.assert_no_result(self.ok(self.resolve(hops[0])))
        # 4번째 리디렉션의 목적지는 주소 글자만 해석하고 접속하지 않는다(5번째는 따라갈 수 없다).
        self.assertEqual(self.visited, hops[:4])
        # 4번째 목적지에 좌표가 있으면 해석한다.
        self.visited.clear()
        self.redirects = dict(zip(hops[:4], hops[1:4] + [self.PIN]))
        self.assertEqual(self.ok(self.resolve(hops[0]))["precision"], "pin")
        self.assertEqual(self.visited, hops[:4])

    def test_pin_link_is_followed_without_cookies_or_keys(self):
        self.redirects = {self.SHORT: "https://maps.app.goo.gl/next", "https://maps.app.goo.gl/next": self.PIN}
        result = self.ok(self.resolve(self.SHORT))
        self.assertEqual(
            result,
            {"name": "오사카성", "lat": 34.6873, "lng": 135.5259, "precision": "pin", "candidates": [], "url": self.SHORT},
        )
        for request in self.sent:
            self.assertNotIn("cookie", request.headers)
            self.assertNotIn("x-goog-api-key", request.headers)

    def test_address_with_coordinates_is_not_requested(self):
        for url, expected in (
            (self.PIN, ("pin", 34.6873, 135.5259)),
            ("https://maps.google.com/?q=34.5,135.1", ("pin", 34.5, 135.1)),
            ("https://www.google.com/maps/search/?api=1&query=-33.8%2C151.2", ("pin", -33.8, 151.2)),
            ("https://maps.google.com/?ll=1,2", ("pin", 1.0, 2.0)),
            ("https://www.google.com/maps/@34.5,135.1,12z", ("view", 34.5, 135.1)),
        ):
            with self.subTest(url=url):
                result = self.ok(self.resolve(url))
                self.assertEqual((result["precision"], result["lat"], result["lng"]), expected)
        self.assertEqual(self.visited, [])
        self.assert_no_result(self.ok(self.resolve("https://maps.google.com/?q=999,999")))

    def test_name_only_returns_candidates(self):
        url = "https://www.google.com/maps/place/Osaka+Castle/"
        with mock.patch.object(settings, "google_places_server_key", "test-key"):
            result = self.ok(self.resolve(url))
            self.assertEqual((result["name"], result["lat"], result["precision"]), ("Osaka Castle", None, None))
            self.assertEqual([c["distance_m"] for c in result["candidates"]], [None] * 5)
            biased = self.ok(self.resolve(url + "@34.6,135.5,15z"))
            self.assertEqual((biased["lat"], len(biased["candidates"])), (None, 5))
            self.assertGreater(biased["candidates"][0]["distance_m"], 0)
            with mock.patch.dict(usage.DAILY_CAPS, {"places_text": 0}):
                limited = self.ok(self.resolve(url + "@34.6,135.5,15z"))
        self.assertEqual((limited["candidates"], limited["precision"], limited["lat"]), ([], "view", 34.6))
        with Session(engine) as db:
            self.assertEqual(usage.used_today(db, "places_text"), 2)

    def test_name_in_query_text(self):
        """휴대폰 공유 링크: 좌표 없이 이름과 주소만 온다."""
        self.redirects = {self.SHORT: "https://maps.google.com/?q=%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1,+1-1&ftid=0x1:0x2"}
        with mock.patch.object(settings, "google_places_server_key", "test-key"):
            result = self.ok(self.resolve(self.SHORT))
            self.assertEqual((result["name"], len(result["candidates"])), ("오사카성, 1-1", 5))
            found = self.ok(self.resolve("https://www.google.com/maps/search/Osaka+Castle/"))
            self.assertEqual(found["name"], "Osaka Castle")
        self.assertIsNone(self.ok(self.resolve("https://maps.google.com/?q=place_id:abc"))["name"])

    def test_total_time_limit(self):
        async def slow(_transport, request):
            await asyncio.sleep(5)

        with (
            mock.patch.object(httpx.AsyncHTTPTransport, "handle_async_request", slow),
            mock.patch("app.services.map_link.TOTAL_TIMEOUT_SECONDS", 0.05),
        ):
            self.assert_no_result(self.ok(self.resolve(self.SHORT)))


if __name__ == "__main__":
    unittest.main()
