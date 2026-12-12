import asyncio
import random
from collections import OrderedDict
from pathlib import Path
from secrets import token_urlsafe
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from src.battle import CATALOG, Battle, IllegalMove, Unit, advance
from src.config import get_settings

STATIC_DIR = Path(__file__).parent / "static"
app = FastAPI()
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
games: OrderedDict[str, Battle] = OrderedDict()
busy: set[str] = set()


class Start(BaseModel):
    team: list[int] = Field(min_length=3, max_length=3)
    mode: Literal["practice", "ai"]


class Order(BaseModel):
    turn: int = Field(ge=1)
    command: str = Field(min_length=1, max_length=200, pattern=r"\S")


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/options")
def options():
    return {"model": get_settings().llm_model if get_settings().llm_api_base else None}


@app.post("/api/battles")
async def start(data: Start):
    if len(set(data.team)) != 3 or not set(data.team) <= CATALOG.keys():
        raise HTTPException(422, "請選三隻不同的怪獸")
    if data.mode == "ai" and not get_settings().llm_api_base:
        raise HTTPException(503, "尚未設定模型")
    if len(games) >= 512:
        stale = next((k for k in games if k not in busy), None)
        if stale is None:
            raise HTTPException(503, "對戰已滿")
        del games[stale]
    key = token_urlsafe(24)
    opponents = random.sample(sorted(CATALOG.keys() - set(data.team)), 3)
    games[key] = Battle(
        lineup=data.team,
        player=[Unit(id=i) for i in data.team],
        opponent=[Unit(id=i) for i in opponents],
        mode=data.mode,
    )
    games[key].opponent[0].guard = True
    return {"id": key, "battle": games[key]}


@app.get("/api/battles/{key}")
async def read(key: str) -> Battle:
    if key not in games:
        raise HTTPException(404, "對戰已過期，請重新組隊")
    return games[key]


@app.post("/api/battles/{key}/turn")
async def play(key: str, order: Order) -> Battle:
    b = await read(key)
    if key in busy or b.turn != order.turn or b.winner:
        raise HTTPException(409, "回合已更新或處理中，請重新整理")
    busy.add(key)
    try:
        rng = random.Random()
        if b.mode == "ai":
            async with (
                asyncio.timeout(get_settings().llm_timeout),
                httpx.AsyncClient(
                    timeout=get_settings().llm_timeout, trust_env=False
                ) as client,
            ):
                result = await advance(b, order.command.strip(), client, rng)
        else:
            result = await advance(b, order.command.strip(), None, rng)
        games[key] = result
        games.move_to_end(key)
        return result
    except IllegalMove as exc:
        raise HTTPException(422, str(exc)) from exc
    except (
        httpx.HTTPError,
        TimeoutError,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
    ) as exc:
        raise HTTPException(
            502, "模型未就緒、逾時或格式錯誤，回合已保留，請重試"
        ) from exc
    finally:
        busy.remove(key)
