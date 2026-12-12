import random
from typing import Literal

import httpx
from pydantic import BaseModel, Field

from src.agents import Decision, decide
from src.monsters import load_monsters

CATALOG = {m.id: m for m in load_monsters().monsters}
Side = Literal["player", "opponent"]


class Unit(BaseModel):
    id: int
    hp: int = 100
    position: str = "入口平台"
    guard: bool = False
    boost: bool = False
    slowed: bool = False


class Event(BaseModel):
    side: Side
    actor: int
    move: str
    intent: str
    reaction: str
    result: str


class Battle(BaseModel):
    player: list[Unit]
    opponent: list[Unit]
    mode: Literal["practice", "ai"]
    turn: int = 1
    terrain: str = "雨後的高架站台，中央有兩排廢棄貨櫃。"
    winner: Side | None = None
    history: list[Event] = Field(default_factory=list)


def active(team: list[Unit]) -> Unit:
    return next(u for u in team if u.hp)


def resolve(
    actor: Unit, target: Unit, plan: Decision, rng: random.Random
) -> tuple[str, str]:
    monster = CATALOG[actor.id]
    actor.position = plan.position
    skill = monster.skills[plan.action] if plan.action < 4 else None
    kind = skill.type if skill else ("防禦" if plan.action == 4 else "移動")
    move = skill.name if skill else ("防守" if plan.action == 4 else "側翼移動")
    if kind == "防禦":
        actor.guard = True
        return move, "下次受擊減傷 60%"
    if kind in ("支援", "移動"):
        actor.boost = True
        return move, "下次攻擊強化 50%"
    if kind == "控制":
        target.slowed = True
        return move, "敵方下次攻擊威力減半"
    assert skill
    weak = skill.attribute in CATALOG[target.id].weaknesses
    power = (skill.base_power or 24 + plan.action * 5) * rng.uniform(0.9, 1.1)
    damage = (
        power
        * (1.35 if weak else 1)
        * (1.5 if actor.boost else 1)
        * (0.5 if actor.slowed else 1)
        * (0.4 if target.guard else 1)
    )
    tags = [
        label
        for flag, label in [
            (weak, "弱點"),
            (actor.boost, "強化"),
            (actor.slowed, "受控"),
            (target.guard, "格擋"),
        ]
        if flag
    ]
    actor.boost = actor.slowed = target.guard = False
    loss = min(target.hp, max(1, round(damage)))
    target.hp -= loss
    return move, " ".join([f"{CATALOG[target.id].name} −{loss} HP", *tags])


async def advance(
    original: Battle, command: str, client: httpx.AsyncClient | None, rng: random.Random
) -> Battle:
    """Commit only after both decisions succeed. A knockout ends initiative."""
    b = original.model_copy(deep=True)
    actions: list[tuple[Side, list[Unit], list[Unit]]] = [
        ("player", b.player, b.opponent),
        ("opponent", b.opponent, b.player),
    ]
    for side, team, other in actions:
        a, t = active(team), active(other)
        context = {
            "turn": b.turn,
            "side": side,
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
        move, result = resolve(a, t, plan, rng)
        b.terrain = plan.terrain
        if not t.hp:
            if any(u.hp for u in other):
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
