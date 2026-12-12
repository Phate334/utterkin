import asyncio
import random

from src.battle import CATALOG, Battle, Unit, advance


async def fight(a, b, seed):
    rng = random.Random(seed)
    game = Battle(
        player=[Unit(id=i) for i in a],
        opponent=[Unit(id=i) for i in b],
        mode="practice",
    )
    game.opponent[0].guard = True
    for turn in range(60):
        game = await advance(game, "攻擊", None, rng)
        if game.winner:
            return int(game.winner == "player"), turn + 1
    raise RuntimeError((a, b))


async def main():
    wins = {i: 0 for i in CATALOG}
    total = 0
    for i in CATALOG:
        for j in CATALOG:
            if i == j:
                continue
            for seed in range(10):
                p, _n = await fight([i], [j], seed)
                wins[i if p else j] += 1
                total += p
    print("1v1", total / 1320, {i: round(v / 2.2) for i, v in wins.items()})
    rng = random.Random(42)
    results = [
        await fight(ids[:3], ids[3:], s)
        for s in range(3000)
        for ids in [rng.sample(list(CATALOG), 6)]
    ]
    print(
        "3v3",
        sum(p for p, n in results) / len(results),
        sum(n for p, n in results) / len(results),
    )


if __name__ == "__main__":
    asyncio.run(main())
