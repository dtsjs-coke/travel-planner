"""AI 여행 초안: 기본 모델이 답하지 않으면 가벼운 모델로 다시 부른다. 진짜 Gemini는 부르지 않는다."""

import unittest
from unittest import mock

from tests import support  # noqa: F401  (app보다 먼저)

from app.config import settings
from app.main import app
from app.services import ai_trip_suggestion as ai
from app.services.gemini import GeminiError, get_gemini_client

PLAN = {"days": [{"places": []}, {"places": []}]}
BODY = {
    "regions": [{"country": "베트남", "cities": ["다낭"]}],
    "start_date": "2027-02-10", "end_date": "2027-02-11",
    "area_scope": "selected_only", "pace": "normal", "themes": [], "plan_count": 1,
}


class FakeGemini:
    def __init__(self, *results):
        self.results, self.models = list(results), []

    async def generate_json(self, *, model=None, **_):
        self.models.append(model)
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


class FakePlaces:
    async def find_place(self, *args, **kwargs):
        return None

    def __getattr__(self, name):
        async def nothing(*args, **kwargs):
            return None
        return nothing


def busy():
    return GeminiError("Gemini returned 503: high demand", retryable=True)


class AiSuggestionTest(support.ApiTestCase):
    def setUp(self):
        super().setUp()
        app.dependency_overrides[ai.get_places_gateway] = FakePlaces
        self.addCleanup(app.dependency_overrides.clear)
        wait = mock.patch.object(ai, "LLM_RETRY_WAIT_SECONDS", 0)
        wait.start()
        self.addCleanup(wait.stop)

    def ask(self, *results):
        gemini = FakeGemini(*results)
        app.dependency_overrides[get_gemini_client] = lambda: gemini
        return self.client.post("/api/ai/trip-suggestions", json=BODY), gemini.models

    def trips(self):
        return self.client.get("/api/trips").json()

    def test_first_answer_uses_main_model(self):
        response, models = self.ask(PLAN)
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(models, [None])

    def test_busy_main_model_falls_back(self):
        response, models = self.ask(busy(), busy(), PLAN)
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(models, [None, settings.gemini_fallback_model, settings.gemini_fallback_model])
        self.assertEqual(len(self.trips()), 1)

    def test_all_busy_makes_no_trip(self):
        before = len(self.trips())
        response, models = self.ask(busy(), busy(), busy())
        self.assertEqual(response.status_code, 502)
        self.assertEqual(len(models), 3)
        self.assertEqual(len(self.trips()), before)

    def test_bad_request_is_not_repeated(self):
        response, models = self.ask(GeminiError("Gemini returned 400", retryable=False))
        self.assertEqual((response.status_code, len(models)), (502, 1))


if __name__ == "__main__":
    unittest.main()
