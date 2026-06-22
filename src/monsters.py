import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field


MONSTERS_PATH = Path(__file__).parent / "static" / "monsters.json"


class AttributeSystem(BaseModel):
    name: str
    attributes: list[str]


class Skill(BaseModel):
    name: str
    attribute: str
    type: str | None = None
    description: str
    category: str | None = None
    target_type: str | None = None
    base_power: int | None = None
    accuracy: int | None = None
    effects: list[dict[str, Any]] = Field(default_factory=list)
    semantic_tags: list[str] = Field(default_factory=list)


class Monster(BaseModel):
    id: int
    name: str
    attributes: list[str]
    weaknesses: list[str]
    description: str
    team_role: list[str]
    skills: list[Skill]


class MonsterCatalog(BaseModel):
    attribute_system: AttributeSystem
    monsters: list[Monster]


def load_monsters(path: Path = MONSTERS_PATH) -> MonsterCatalog:
    return MonsterCatalog.model_validate(json.loads(path.read_text(encoding="utf-8")))


def _demo() -> None:
    catalog = load_monsters()
    assert catalog.attribute_system.attributes
    assert catalog.monsters
    assert catalog.monsters[0].skills


if __name__ == "__main__":
    _demo()
