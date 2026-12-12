import json
import random
import unittest
from unittest.mock import Mock, patch

import httpx

from src.agents import CounterPlans, Decision
from src.battle import Battle, IllegalMove, Unit, advance, resolve, select_plan
from src.config import get_settings
from src.tactics import FieldState, legal


def move(tactic="direct", action=0):
    return Decision(action=action, tactic=tactic, intent="誘導", reaction="來吧")


class Tactics(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.a = Unit(id=1)
        self.b = Unit(id=3)
        self.field = FieldState()
        self.rng = random.Random(10)

    def test_shared_resources(self):
        a, b = self.a, self.b
        resolve(a, b, move("shelter"), self.rng, field=self.field)
        self.assertTrue(a.covered)
        self.assertFalse(a.ready)
        resolve(b, a, move("breach"), self.rng, field=self.field)
        self.assertFalse(a.covered)
        self.assertEqual(self.field.crates, 1)
        with self.assertRaises(IllegalMove):
            resolve(a, b, move("breach"), self.rng, field=self.field)
        resolve(a, b, move(action=4), self.rng, field=self.field)
        resolve(a, b, move("breach"), self.rng, field=self.field)
        self.assertEqual(self.field.crates, 0)
        self.assertNotIn(
            "shelter", legal(self.field, Unit(id=2).model_dump(), b.model_dump())
        )

    def test_wash(self):
        self.a.rot = 2
        self.a.mark = True
        resolve(self.a, self.b, move("wash"), self.rng, field=self.field)
        self.assertFalse(self.a.mark or self.a.rot)
        self.assertEqual(self.field.pools, 1)

    def test_prediction_risk(self):
        def hp(prediction):
            target = Unit(id=3, prediction=prediction)
            resolve(Unit(id=1), target, move(), random.Random(3))
            return target.hp

        self.assertEqual(hp("鳴") - hp("灼"), 18)

    def test_evaluation_never_mutates_or_spends_real_resources(self):
        self.b.covered = True
        plans = CounterPlans(standard=move(), creative=move("breach"))
        ctx = {"available": [0], "tactics": {"direct", "breach"}}
        chosen = select_plan(plans, ctx, [self.a], [self.b], self.field)
        self.assertEqual(chosen.tactic, "breach")
        self.assertEqual(self.field.crates, 2)
        self.assertEqual(self.b.hp, 100)
        self.assertTrue(self.b.covered)
        ctx["tactics"] = {"direct"}
        self.assertEqual(
            select_plan(plans, ctx, [self.a], [self.b], self.field).tactic, "direct"
        )

    async def test_model_counter_only_sees_public_result(self):
        battle = Battle(player=[self.a], opponent=[self.b], mode="ai")

        def handler(request):
            data = json.loads(request.content)
            ctx = json.loads(data["messages"][1]["content"])
            if ctx["side"] == "player":
                answer = move("shelter")
            else:
                self.assertEqual(ctx["command"], "")
                self.assertNotIn("私密指令", request.content.decode())
                self.assertTrue(ctx["target"]["covered"])
                answer = CounterPlans(standard=move(), creative=move("breach"))
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": answer.model_dump_json()}}]},
            )

        send = Mock(side_effect=handler)
        with patch.object(get_settings(), "llm_api_base", "http://llm/v1"):
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(send), trust_env=False
            ) as client:
                result = await advance(battle, "私密指令", client, self.rng)
        self.assertEqual(send.call_count, 2)
        self.assertTrue(result.history[-1].counter)
        self.assertEqual(result.field.crates, 1)
        self.assertEqual(battle.field.crates, 2)
