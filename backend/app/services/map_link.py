"""구글 지도 링크에서 위치 얻기(v2 명세 9.3).

**임의 주소는 접속하지 않는다.** 허용한 호스트만, 리디렉션을 직접 따라가며 매번 다시 검사한다.
본문은 읽지 않고 쿠키와 키를 보내지 않는다.
"""

import asyncio
import re
from dataclasses import dataclass
from urllib.parse import parse_qs, unquote_plus, urljoin, urlsplit

import httpx

MAX_REDIRECTS = 4
TIMEOUT_SECONDS = 5.0  # 연결, 읽기 각각
TOTAL_TIMEOUT_SECONDS = 10.0  # 리디렉션을 모두 합한 시간
MAX_URL_LENGTH = 2000

# 호스트(완전 일치) → 필요한 경로 앞부분(None이면 제한 없음)
_ALLOWED_HOSTS: dict[str, str | None] = {
    "maps.app.goo.gl": None,
    "goo.gl": "/maps",
    "maps.google.com": None,
    "www.google.com": "/maps",
    "google.com": "/maps",
    "www.google.co.kr": "/maps",
}
_REDIRECT_STATUSES = (301, 302, 303, 307, 308)

_NUMBER = r"-?\d{1,3}(?:\.\d+)?"
_PIN = re.compile(rf"!3d({_NUMBER})!4d({_NUMBER})")
_PAIR = re.compile(rf"^\s*({_NUMBER})\s*,\s*({_NUMBER})\s*$")
_VIEW = re.compile(rf"/@({_NUMBER}),({_NUMBER})(?=[,/?]|$)")


def is_allowed(url: str) -> bool:
    """접속해도 되는 주소인지. 파서마다 다르게 읽힐 수 있는 글자는 통째로 거부한다."""
    if len(url) > MAX_URL_LENGTH or "\\" in url or any(c.isspace() or not c.isprintable() for c in url):
        return False
    try:
        parts = urlsplit(url)
        host = parts.hostname
        if parts.scheme != "https" or host not in _ALLOWED_HOSTS:
            return False
        # netloc이 호스트(+443)와 정확히 같아야 한다: user@, 다른 포트, 끝의 점을 모두 거른다.
        if parts.netloc.lower() not in (host, f"{host}:443"):
            return False
        # 실제 요청을 보내는 파서도 같은 호스트로 읽어야 한다.
        if httpx.URL(url).host != host:
            return False
    except (ValueError, httpx.InvalidURL):
        return False
    prefix = _ALLOWED_HOSTS[host]
    if prefix is None:
        return True
    path = parts.path
    # `/maps/../url?q=` 처럼 경로를 거슬러 올라가는 것은 받지 않는다.
    if any(unquote_plus(segment) in (".", "..") for segment in path.split("/")):
        return False
    return path == prefix or path.startswith(prefix + "/")


def _coords(lat: str, lng: str) -> tuple[float, float] | None:
    pair = float(lat), float(lng)
    return pair if -90 <= pair[0] <= 90 and -180 <= pair[1] <= 180 else None


def _pin_of(url: str) -> tuple[float, float] | None:
    matches = _PIN.findall(url)
    return _coords(*matches[-1]) if matches else None


def _query_of(url: str) -> tuple[float, float] | None:
    query = parse_qs(urlsplit(url).query)
    for key in ("q", "query", "ll"):
        for value in query.get(key, []):
            match = _PAIR.match(value)
            if match and (pair := _coords(*match.groups())):
                return pair
    return None


def _view_of(url: str) -> tuple[float, float] | None:
    match = _VIEW.search(urlsplit(url).path)
    return _coords(*match.groups()) if match else None


def _name_of(url: str) -> str | None:
    parts = urlsplit(url)
    segments = parts.path.split("/")
    for index, segment in enumerate(segments[:-1]):
        if segment not in ("place", "search"):
            continue
        name = unquote_plus(segments[index + 1]).strip()
        if name and not name.startswith("@") and not _PAIR.match(name):
            return name[:150]
    # 휴대폰에서 공유하면 `?q=이름, 주소&ftid=...`처럼 좌표 없이 글자만 오는 형식이 있다.
    query = parse_qs(parts.query)
    for key in ("q", "query"):
        for value in query.get(key, []):
            name = value.strip()
            if name and not _PAIR.match(name) and not name.lower().startswith("place_id:"):
                return name[:150]
    return None


def _has_coords(url: str) -> bool:
    return any(find(url) for find in (_pin_of, _query_of, _view_of))


@dataclass(frozen=True)
class LinkInfo:
    name: str | None
    pin: tuple[float, float] | None  # 그 장소의 좌표
    view: tuple[float, float] | None  # 화면 중심일 뿐


async def follow(url: str) -> list[str]:
    """허용한 주소만 따라간 경로. 좌표가 든 주소를 만나면 더 접속하지 않는다."""
    chain = [url]
    try:
        async with asyncio.timeout(TOTAL_TIMEOUT_SECONDS):
            await _follow_into(chain)
    except TimeoutError:
        pass  # 거기까지 얻은 주소만 해석한다.
    return chain


async def _follow_into(chain: list[str]) -> None:
    for _ in range(MAX_REDIRECTS):
        current = chain[-1]
        if _has_coords(current):
            break
        try:
            # 요청마다 새 클라이언트: 앞 응답의 쿠키를 다음 요청에 싣지 않는다.
            async with httpx.AsyncClient(
                timeout=TIMEOUT_SECONDS, follow_redirects=False, trust_env=False
            ) as client:
                async with client.stream("GET", current) as response:
                    status = response.status_code
                    location = response.headers.get("location")
            if status not in _REDIRECT_STATUSES or not location:
                break
            target = urljoin(current, location)
        except (httpx.HTTPError, httpx.InvalidURL, ValueError):
            break
        if not is_allowed(target):
            break
        chain.append(target)


def parse(chain: list[str]) -> LinkInfo:
    """뒤(마지막으로 도착한 주소)부터 본다."""

    def first(find):
        return next((value for url in reversed(chain) if (value := find(url))), None)

    return LinkInfo(
        name=first(_name_of), pin=first(_pin_of) or first(_query_of), view=first(_view_of)
    )
