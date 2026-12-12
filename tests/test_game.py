import json
import random
import unittest
from unittest.mock import patch

import httpx

from src.agents import CounterPlans, Decision
from src.battle import Unit, resolve
from src.config import get_settings
from src.main import app, busy, games


def plan(action):
    return Decision(action=action, intent="突襲", reaction="走！", tactic="direct")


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
            CounterPlans(standard=plan(0), creative=plan(0)).model_dump_json(),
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
        self.assertIn("高架站台", state["terrain"])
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
        self.assertEqual(t.hp, 76)

    async def test_rotation_and_initiative(self):
        await self.start()
        b = games[self.key]
        self.assertTrue(b.opponent[0].guard)
        b.opponent[0].hp = 1
        result = (
            await self.api.post(self.url, json={"turn": 1, "command": "震頻破陣"})
        ).json()
        self.assertEqual(result["initiative"], "opponent")
        result = (
            await self.api.post(self.url, json={"turn": 2, "command": "換手"})
        ).json()
        self.assertEqual(result["history"][-2]["side"], "opponent")
        self.assertEqual([u["id"] for u in result["player"]], [2, 3, 1])
        self.assertEqual(result["lineup"], [1, 2, 3])

    async def test_cooldown_rollback(self):
        await self.start()
        await self.api.post(self.url, json={"turn": 1, "command": "暴走回授"})
        before = games[self.key].model_dump()
        response = await self.api.post(
            self.url, json={"turn": 2, "command": "暴走回授"}
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(games[self.key].model_dump(), before)
        await self.api.post(self.url, json={"turn": 2, "command": "防守"})
        self.assertEqual(games[self.key].player[0].cooldowns[3], 1)

    def test_marked_relay(self):
        scout, hunter, target = Unit(id=12), Unit(id=1), Unit(id=4)
        team = [scout, hunter]
        resolve(scout, target, plan(3), random.Random(0), team)
        self.assertTrue(target.mark and hunter.guard)
        self.assertIs(team[0], hunter)
        hp = target.hp
        resolve(hunter, target, plan(2), random.Random(0))
        self.assertEqual(hp - target.hp, 42)
        self.assertFalse(target.mark)

    def test_rot_and_cleanse(self):
        elk, bug = Unit(id=10), Unit(id=8)
        resolve(elk, bug, plan(0), random.Random(1))
        self.assertEqual(bug.rot, 2)
        resolve(bug, elk, plan(0), random.Random(2))
        self.assertEqual(bug.rot, 0)
        bug.rot = 2
        bug.hp = 100
        resolve(elk, bug, plan(1), random.Random(0))
        self.assertEqual(bug.rot, 0)
        self.assertEqual(bug.hp, 42)

    def test_catalog_actions(self):
        from src.battle import CATALOG

        for actor in CATALOG:
            for enemy in CATALOG:
                if actor == enemy:
                    continue
                for i in range(4):
                    a, t = Unit(id=actor), Unit(id=enemy)
                    ally, bench = Unit(id=1, hp=99), Unit(id=2, hp=5)
                    move, _ = resolve(
                        a, t, plan(i), random.Random(5), [a, ally], [t, bench]
                    )
                    self.assertEqual(move, CATALOG[actor].skills[i].name)
                    self.assertEqual(a.cooldowns[i], [0, 1, 1, 2][i])
                    self.assertTrue(
                        0 < t.hp < 100 and 0 < bench.hp <= 5 and ally.hp <= 100
                    )
