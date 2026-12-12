import random
from typing import Literal

import httpx
from pydantic import BaseModel, Field

from src.agents import Decision, decide
from src.monsters import load_monsters

CATALOG = {m.id: m for m in load_monsters().monsters}
Side = Literal["player", "opponent"]


class IllegalMove(ValueError):
    pass


class Unit(BaseModel):
    id: int
    hp: int = 100
    position: str = "入口平台"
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


class Battle(BaseModel):
    player: list[Unit]
    lineup: list[int] = Field(default_factory=list)
    opponent: list[Unit]
    mode: Literal["practice", "ai"]
    turn: int = 1
    initiative: Side = "player"
    terrain: str = "雨後的高架站台，中央有兩排廢棄貨櫃。"
    winner: Side | None = None
    history: list[Event] = Field(default_factory=list)


def active(team: list[Unit]) -> Unit:
    return next(u for u in team if u.hp)


def reserves(team: list[Unit]) -> list[Unit]:
    return [u for u in team if u.hp][1:]


def rotate(team: list[Unit]) -> None:
    team.append(team.pop(team.index(active(team))))


def resolve(
    actor: Unit,
    target: Unit,
    plan: Decision,
    rng: random.Random,
    team: list[Unit] | None = None,
    other: list[Unit] | None = None,
) -> tuple[str, str]:
    team = team or [actor]
    other = other or [target]
    monster = CATALOG[actor.id]
    action = plan.action
    if action < 4 and actor.cooldowns[action]:
        raise ValueError("技能冷卻中")
    if action == 6 and not reserves(team):
        raise ValueError("沒有可換手的隊友")
    actor.position = plan.position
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
    power = skill.base_power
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
        * (0.4 if block else 1)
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
        plan = await decide(
            client,
            CATALOG[a.id],
            CATALOG[t.id],
            command if side == "player" else "",
            context,
        )
        if plan.action not in context["available"]:
            if client is None:
                raise IllegalMove("技能冷卻中或無法換手，請改用其他指令")
            plan.action = 0
            plan.intent = "原定行動不可用，改用第一招"
            plan.reaction = "改變戰術！"
            plan.position = a.position
            plan.terrain = b.terrain
        move, result = resolve(a, t, plan, rng, team, other)
        b.terrain = plan.terrain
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
            )
        )
        if not t.hp:
            break
    b.history = b.history[-6:]
    b.turn += 1
    return b
