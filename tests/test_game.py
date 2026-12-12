import json
import random
import unittest
from unittest.mock import patch

import httpx

from src.agents import Decision
from src.battle import Unit, resolve
from src.config import get_settings
from src.main import app, busy, games


def plan(action):
    return Decision(
        action=action, intent="突襲", reaction="走！", position="側翼", terrain="濃霧"
    )


class Tests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.api = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
            trust_env=False,
        )
        self.addAsyncCleanup(self.api.aclose)
        self.settings = patch.object(get_settings(), "llm_api_base", "http://llm/v1")
        self.settings.start()
        self.addCleanup(self.settings.stop)
        self.addCleanup(games.clear)
        self.order = {"turn": 1, "command": "突襲"}

    async def start(self, mode="practice"):
        result = await self.api.post(
            "/api/battles", json={"team": [1, 2, 3], "mode": mode}
        )
        self.key = result.json()["id"]
        self.url = "/api/battles/" + self.key + "/turn"

    async def test_input(self):
        for team in [[1, 2, 2], [1, 2, 99], [1]]:
            r = await self.api.post(
                "/api/battles", json={"team": team, "mode": "practice"}
            )
            self.assertEqual(r.status_code, 422)
        await self.start()
        r = await self.api.post(self.url, json={"turn": 1, "command": " "})
        self.assertEqual(r.status_code, 422)

    async def test_knockout_and_stale(self):
        await self.start()
        games[self.key].opponent[0].hp = 1
        state = (await self.api.post(self.url, json=self.order)).json()
        self.assertEqual(len(state["history"]), 1)
        self.assertEqual(state["player"][0]["hp"], 100)
        self.assertEqual(state["opponent"][0]["hp"], 0)
        self.assertEqual(
            (await self.api.post(self.url, json=self.order)).status_code, 409
        )

    async def test_end(self):
        await self.start()
        for i in range(1, 40):
            state = (
                await self.api.post(self.url, json={"turn": i, "command": "攻擊"})
            ).json()
            if state["winner"]:
                break
        self.assertTrue(state["winner"])
        self.assertEqual(
            (
                await self.api.post(
                    self.url, json={"turn": state["turn"], "command": "攻擊"}
                )
            ).status_code,
            409,
        )

    async def test_agent_contract_and_rollback(self):
        await self.start("ai")
        original = games[self.key].model_dump()
        replies = [
            plan(4).model_dump_json(),
            '{"hp":0}',
            plan(5).model_dump_json(),
            plan(0).model_dump_json(),
        ]

        def handler(req):
            body = json.loads(req.content)
            self.assertEqual(req.url.path, "/v1/chat/completions")
            self.assertEqual(body["response_format"]["type"], "json_schema")
            self.assertIn("skills", json.loads(body["messages"][1]["content"])["actor"])
            return httpx.Response(
                200, json={"choices": [{"message": {"content": replies.pop(0)}}]}
            )

        client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        )
        with patch("src.main.httpx.AsyncClient", return_value=client):
            self.assertEqual(
                (await self.api.post(self.url, json=self.order)).status_code, 502
            )
        self.assertEqual(games[self.key].model_dump(), original)
        client = httpx.AsyncClient(
            transport=httpx.MockTransport(handler), trust_env=False
        )
        with patch("src.main.httpx.AsyncClient", return_value=client):
            state = (await self.api.post(self.url, json=self.order)).json()
        self.assertEqual(state["terrain"], "濃霧")
        self.assertTrue(state["player"][0]["boost"])
        self.assertEqual(state["turn"], 2)

    async def test_timeout_and_busy(self):
        await self.start("ai")
        with patch("src.main.advance", side_effect=TimeoutError):
            self.assertEqual(
                (await self.api.post(self.url, json=self.order)).status_code, 502
            )
        self.assertNotIn(self.key, busy)
        busy.add(self.key)
        self.addCleanup(busy.clear)
        self.assertEqual(
            (await self.api.post(self.url, json=self.order)).status_code, 409
        )
        self.assertEqual(games[self.key].turn, 1)

    def test_status_consumption(self):
        a, t = Unit(id=1), Unit(id=2)
        rng = random.Random(0)
        resolve(a, t, plan(3), rng)
        resolve(t, a, plan(3), rng)
        resolve(t, a, plan(4), rng)
        self.assertTrue(a.boost and a.slowed and t.guard)
        resolve(a, t, plan(1), rng)
        self.assertFalse(a.boost or a.slowed or t.guard)
        self.assertGreater(t.hp, 80)
