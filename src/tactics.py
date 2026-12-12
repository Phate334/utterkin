"""Shared, public rules for interpreting a free-form stunt."""

from typing import Literal

from pydantic import BaseModel, Field

Tactic = Literal["direct", "shelter", "breach", "wash", "read", "feint"]


class FieldState(BaseModel):
    crates: int = Field(default=2, ge=0, le=2)
    pools: int = Field(default=2, ge=0, le=2)

    def describe(self) -> str:
        cover = f"貨櫃掩體 ×{self.crates}" if self.crates else "貨櫃已崩塌"
        water = f"積水 ×{self.pools}" if self.pools else "地面已乾"
        return f"雨後的高架站台 · {cover} · {water}"


RULES = {
    "direct": "照常行動，回復機變。防守、移動、換手只能採用常規行動。",
    "shelter": "借貨櫃掩護，本擊威力 −4，下一次受擊減 9。換手失效。",
    "breach": "破壞一座貨櫃，本擊威力 −3，穿透掩護，若有掩護再加 6 威力。",
    "wash": "消耗一處積水，本擊威力 −5，先洗去自己的標記與腐蝕。",
    "read": "預判對手上次攻擊的源質，下次受擊同源質減 13，猜錯多受 5。換手失效。",
    "feint": "誘導對手，本擊威力 −4，將敵方防守減傷從 60% 降到 20%。",
}
LABELS = {
    "direct": "常規",
    "shelter": "借掩體",
    "breach": "破壞掩體",
    "wash": "沖洗",
    "read": "預判",
    "feint": "佯攻",
}


def legal(field: FieldState, actor: dict, target: dict) -> dict[str, str]:
    options = ["direct"]
    if actor["ready"]:
        if field.crates and not actor["covered"] and not actor["prediction"]:
            options.append("shelter")
        if field.crates:
            options.append("breach")
        if field.pools and (actor["mark"] or actor["rot"]):
            options.append("wash")
        if target["last_element"] and not actor["covered"] and not actor["prediction"]:
            options.append("read")
        if target["guard"]:
            options.append("feint")
    return {k: RULES[k] for k in options}
