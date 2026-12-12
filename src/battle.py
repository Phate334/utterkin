import random
from typing import Literal

import httpx
from pydantic import BaseModel, Field, computed_field

from src.agents import CounterPlans, Decision, decide
from src.monsters import load_monsters
from src.tactics import LABELS, FieldState, legal

CATALOG = {m.id: m for m in load_monsters().monsters}
Side = Literal["player", "opponent"]


class IllegalMove(ValueError):
    pass


class Unit(BaseModel):
    id: int
    hp: int = 100
    position: str = "入口平台"
    ready: bool = True
    covered: bool = False
    last_element: str = ""
    prediction: str = ""
    guard: bool = False
    boost: bool = False
    slowed: bool = False
    mark: bool = False
    rot: int = 0
    last: int = -1
    cooldowns: list[int] = Field(default_factory=lambda: [0] * 4)


class Event(BaseModel):
    side: Side
    actor: int
    move: str
    intent: str
    reaction: str
    result: str
    counter: bool = False


class Battle(BaseModel):
    player: list[Unit]
    lineup: list[int] = Field(default_factory=list)
    opponent: list[Unit]
    mode: Literal["practice", "ai"]
    turn: int = 1
    initiative: Side = "player"
    field: FieldState = Field(default_factory=FieldState)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def terrain(self) -> str:
        return self.field.describe()

    winner: Side | None = None
    history: list[Event] = Field(default_factory=list)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def tactics(self) -> dict[str, str]:
        if self.winner:
            return {}
        options = legal(
            self.field,
            active(self.player).model_dump(),
            active(self.opponent).model_dump(),
        )
        return {LABELS[k]: v for k, v in options.items()}


def active(team: list[Unit]) -> Unit:
    return next(u for u in team if u.hp)


def reserves(team: list[Unit]) -> list[Unit]:
    return [u for u in team if u.hp][1:]


def rotate(team: list[Unit]) -> None:
    outgoing = active(team)
    outgoing.covered = False
    outgoing.prediction = ""
    outgoing.position = "入口平台"
    team.append(team.pop(team.index(active(team))))


def resolve(
    actor: Unit,
    target: Unit,
    plan: Decision,
    rng: random.Random,
    team: list[Unit] | None = None,
    other: list[Unit] | None = None,
    field: FieldState | None = None,
) -> tuple[str, str]:
    team = team or [actor]
    other = other or [target]
    monster = CATALOG[actor.id]
    action = plan.action
    if action < 4 and actor.cooldowns[action]:
        raise ValueError("技能冷卻中")
    if action == 6 and not reserves(team):
        raise ValueError("沒有可換手的隊友")
    field = field or FieldState()
    tactic = plan.tactic
    if tactic != "direct" and (
        action >= 4
        or tactic not in legal(field, actor.model_dump(), target.model_dump())
    ):
        raise IllegalMove("機變尚未回復或地形不適用")
    actor.ready = tactic == "direct"
    if action == 5:
        actor.position = "側翼"
    elif not actor.covered:
        actor.position = "中央平台"
    actor.cooldowns = [max(0, c - 1) for c in actor.cooldowns]
    last, actor.last = actor.last, action
    if action == 6:
        rotate(team)
        return "換手", f"{CATALOG[active(team).id].name} 上場"
    if action == 4:
        actor.guard = True
        return "防守", "下次受擊減傷 60%"
    if action == 5:
        actor.boost = True
        return "側翼移動", "下次攻擊強化 50%"
    skill = monster.skills[action]
    actor.cooldowns[action] = skill.cooldown
    fx = set(skill.effects)
    tags = []
    actor.last_element = skill.attribute
    if tactic != "direct":
        tags.append(LABELS[tactic])
    if tactic == "wash":
        field.pools -= 1
        actor.mark = False
        actor.rot = 0
        actor.position = "排水溝旁"
    if tactic == "shelter":
        actor.covered = True
        actor.position = "貨櫃後"
    if tactic == "read":
        actor.prediction = target.last_element
        tags.append(f"預判{actor.prediction}源質")
    if tactic == "breach":
        field.crates -= 1
        tags.append("貨櫃 −1")
        if not field.crates:
            actor.covered = False
            if actor.position == "貨櫃後":
                actor.position = "中央平台"

    if "cleanse" in fx:
        actor.mark = actor.slowed = False
        actor.rot = 0
        tags.append("淨化")
    if "strip" in fx and (target.guard or target.boost):
        target.guard = target.boost = False
        tags.append("解除增益")
    if "steal" in fx and target.boost:
        actor.boost, target.boost = True, False
        tags.append("奪取強化")
    power = skill.base_power - {"shelter": 4, "breach": 3, "wash": 5, "feint": 4}.get(
        tactic, 0
    )
    if tactic == "breach" and target.covered:
        power += 6
        tags.append("拆掩護 威力 +6")
    conditions = {
        "hunt": (target.mark, 10),
        "rage": (actor.hp <= 45, 10),
        "riposte": (actor.guard or actor.hp <= 50, 9),
        "exploit": (target.rot > 0 or target.slowed, 10),
        "tempo": (last == 0, 8),
        "salvage": (True, 5 * sum(u.hp == 0 for u in team)),
        "heat": (last == 1, 7),
        "shock": (last == 1, 13),
        "detonate": (True, 9 * target.rot),
    }
    for effect, (ready, bonus) in conditions.items():
        if effect in fx and ready and bonus:
            power += bonus
            tags.append(f"威力 +{bonus}")
    if "detonate" in fx:
        target.rot = 0
    infected = bool(target.rot)
    shield = "guard" in fx or ("mist" in fx and target.slowed)
    weak = skill.attribute in CATALOG[target.id].weaknesses
    block = target.guard and "pierce" not in fx
    damage = (
        power
        * rng.uniform(0.9, 1.1)
        * (1.35 if weak else 1)
        * (1.5 if actor.boost else 1)
        * (0.5 if actor.slowed else 1)
        * ((0.8 if tactic == "feint" else 0.4) if block else 1)
    )
    tags.extend(
        label
        for flag, label in [
            (weak, "弱點"),
            (actor.boost, "強化"),
            (actor.slowed, "受控"),
            (block, "格擋"),
            (target.mark, "標記 +6"),
            (infected, "腐蝕 +5"),
        ]
        if flag
    )
    if target.covered:
        if tactic != "breach":
            damage -= 9
            tags.append("掩護 −9")
        target.covered = False
        target.position = "中央平台"
    if target.prediction:
        hit = target.prediction == skill.attribute
        damage += -13 if hit else 5
        tags.append("預判成功 −13" if hit else "預判落空 +5")
        target.prediction = ""
    loss = min(target.hp, max(1, round(damage)) + 6 * target.mark + 5 * infected)
    bench = reserves(other)
    target.hp -= loss
    target.guard = actor.slowed = False
    actor.boost = "boost" in fx
    if actor.boost:
        tags.append("獲得強化")
    if shield:
        actor.guard = True
        tags.append("獲得防守")
    target.mark = "mark" in fx
    target.rot = 2 if "rot" in fx else max(0, target.rot - 1)
    if target.hp:
        if target.mark:
            tags.append("施加標記")
        if "rot" in fx:
            tags.append("腐蝕 ×2")
        if "slow" in fx or ("chill" in fx and last == 0):
            target.slowed = True
            tags.append("壓制")
    if bench and "splash" in fx:
        victim = bench[0]
        chip = min(10, victim.hp - 1)
        victim.hp -= chip
        tags.append(f"{CATALOG[victim.id].name} −{chip} HP")

    def heal(unit: Unit, value: int) -> None:
        gain = min(value, 100 - unit.hp)
        if gain:
            unit.hp += gain
            tags.append(f"{CATALOG[unit.id].name} +{gain} HP")

    if "heal" in fx:
        heal(actor, 15)
    if "siphon" in fx:
        heal(actor, round(loss * 0.4))
    if "drain" in fx and infected:
        heal(actor, 16)
    if reserves(team):
        ally = reserves(team)[0]
        if "healNext" in fx:
            heal(ally, 18)
        if "guardNext" in fx:
            ally.guard = True
            tags.append(f"{CATALOG[ally.id].name} 防守")
        if "boostNext" in fx:
            ally.boost = True
            tags.append(f"{CATALOG[ally.id].name} 強化")
        if "pivot" in fx:
            rotate(team)
            tags.append(f"{CATALOG[ally.id].name} 上場")
    return skill.name, " · ".join([f"{CATALOG[target.id].name} −{loss} HP", *tags])


def valid(plan: Decision, ctx: dict) -> bool:
    return (
        plan.action in ctx["available"]
        and plan.tactic in ctx["tactics"]
        and (plan.action < 4 or plan.tactic == "direct")
    )


def select_plan(
    proposal: Decision | CounterPlans,
    ctx: dict,
    team: list[Unit],
    other: list[Unit],
    field: FieldState,
) -> Decision:
    """Evaluate public, immediate outcomes without consuming the actual turn RNG."""
    plans = (
        [proposal.standard, proposal.creative]
        if isinstance(proposal, CounterPlans)
        else [proposal]
    )
    candidates = [p for p in plans if valid(p, ctx)]
    if not candidates:
        return Decision(
            action=0,
            tactic="direct",
            intent="原定戰術不可用，改用第一招",
            reaction="改變戰術！",
        )
    if len(candidates) == 1:
        return candidates[0]

    def value(units: list[Unit]) -> float:
        return sum(
            u.hp
            + 9 * u.guard
            + 10 * u.boost
            + 7 * u.covered
            + 3 * bool(u.prediction)
            - 9 * u.slowed
            - 6 * u.mark
            - 4 * u.rot
            + 2 * u.ready
            for u in units
            if u.hp
        )

    def score(plan: Decision) -> float:
        allies = [u.model_copy(deep=True) for u in team]
        enemies = [u.model_copy(deep=True) for u in other]
        target = active(enemies)
        resolve(
            active(allies), target, plan, Preview(), allies, enemies, field.model_copy()
        )
        return value(allies) - value(enemies) + 25 * (not target.hp)

    basic, creative = candidates
    return creative if score(creative) >= score(basic) - 3 else basic


class Preview(random.Random):
    def uniform(self, a: float, b: float) -> float:
        return (a + b) / 2


async def advance(
    original: Battle, command: str, client: httpx.AsyncClient | None, rng: random.Random
) -> Battle:
    """Commit only after both decisions succeed. A knockout ends initiative."""
    b = original.model_copy(deep=True)
    actions: list[tuple[Side, list[Unit], list[Unit]]] = [
        ("player", b.player, b.opponent),
        ("opponent", b.opponent, b.player),
    ]
    if b.initiative == "opponent":
        actions.reverse()
    for side, team, other in actions:
        a, t = active(team), active(other)
        context: dict = {
            "turn": b.turn,
            "side": side,
            "initiative": b.initiative,
            "field": b.field.model_dump(),
            "tactics": legal(b.field, a.model_dump(), t.model_dump()),
            "allies": [
                dict(u.model_dump(), name=CATALOG[u.id].name) for u in reserves(team)
            ],
            "enemy_reserves": [
                dict(u.model_dump(), name=CATALOG[u.id].name) for u in reserves(other)
            ],
            "defeated": sum(u.hp == 0 for u in team),
            "available": [i for i, c in enumerate(a.cooldowns) if not c]
            + [4, 5]
            + ([6] if reserves(team) else []),
            "self": a.model_dump(),
            "target": t.model_dump(),
            "terrain": b.terrain,
            "recent": [e.model_dump() for e in b.history[-6:]],
        }
        proposal = await decide(
            client,
            CATALOG[a.id],
            CATALOG[t.id],
            command if side == "player" else "",
            context,
        )
        if (
            client is None
            and isinstance(proposal, Decision)
            and not valid(proposal, context)
        ):
            raise IllegalMove("技能冷卻中或無法換手，請改用其他指令")
        plan = select_plan(proposal, context, team, other, b.field)
        move, result = resolve(a, t, plan, rng, team, other, b.field)

        if not t.hp:
            if any(u.hp for u in other):
                b.initiative = "opponent" if side == "player" else "player"
                result += f"，{CATALOG[active(other).id].name} 接替上場"
            else:
                b.winner = side
                result += "，全隊退場"
        b.history.append(
            Event(
                side=side,
                actor=a.id,
                move=move,
                intent=plan.intent,
                reaction=plan.reaction,
                result=result,
                counter=isinstance(proposal, CounterPlans)
                and plan is proposal.creative
                and plan != proposal.standard,
            )
        )
        if not t.hp:
            break
    b.history = b.history[-6:]
    b.turn += 1
    return b
