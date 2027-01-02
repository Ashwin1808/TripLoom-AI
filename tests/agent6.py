"""V6 integration test. Run with the planner's environment and PYTHONPATH=planner.

Use real local Redis, MiniLM, pgvector and optionally Qwen. All cinema, video,
location and tracing responses are fixtures. No third-party calls or order writes.
"""

import asyncio
import gzip
import json
import os
import secrets
import tempfile
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import httpx
from psycopg import sql

os.environ.update(
    CINEMA_AGENT="1",
    AI_PROVIDER="local",
    STANDBY_URL="",
    OTEL_EXPORTER_OTLP_ENDPOINT="",
    TMDB_TOKEN="fixture",
    YOUTUBE_API_KEY="fixture",
    LANGFUSE_PUBLIC_KEY="fixture",
    LANGFUSE_SECRET_KEY="fixture",
    LANGFUSE_REGION="eu",
    GATEWAY_URL="http://web:8080",
)
import app
import library
from concierge import IST, pick_seats

token = app.TOKEN
session = secrets.token_hex(32)
schema = "agentqa_" + session[:12]
connect = library.connect
tomorrow = (datetime.now(IST) + timedelta(days=1)).replace(minute=0, second=0, microsecond=0)
films = [
    dict(id="MV11", title="The Red File", language="Tamil", rating="U"),
    dict(id="MV12", title="Summer", language="Tamil", rating="U"),
]
generations, traces, reads = [], [], []
offline = False


def isolated():
    db = connect()
    db.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
    return db


def dataset():
    with tempfile.TemporaryDirectory() as tmp:
        for kind, rows in [
            (
                "basics",
                "tconst\ttitleType\tprimaryTitle\tisAdult\tstartYear\truntimeMinutes\tgenres\ntt111\tmovie\tThe Red File\t0\t2025\t123\tThriller\n",
            ),
            ("ratings", "tconst\taverageRating\tnumVotes\ntt111\t7.5\t145\n"),
        ]:
            with gzip.open(Path(tmp) / f"title.{kind}.tsv.gz", "wt") as f:
                f.write(rows)
        assert library.import_imdb(Path(tmp)) == 1
        assert library.rating("The Red File", "2025", None)["votes"] == 145
        with gzip.open(Path(tmp) / "title.ratings.tsv.gz", "wt") as f:
            f.write("tconst\taverageRating\tnumVotes\ntt222\t2\t1\n")
        try:
            library.import_imdb(Path(tmp))
            raise AssertionError("Snapshot was replaced without a match")
        except ValueError:
            assert library.rating("", "", "tt111")["rating"] == 7.5
    print("PASS · compressed IMDb import, ratings join and rollback on bad snapshot")


class PrivateCache:
    async def get(self, key):
        return await app.redis.get(schema + ":" + key)

    async def set(self, key, data, ex):
        return await app.redis.set(schema + ":" + key, data, ex=min(ex, 90))


async def intercept(req):
    path = req.url.path

    def ok(**data):
        return httpx.Response(200, json=data)

    if path.endswith("/chat/completions"):
        if offline:
            return httpx.Response(503)
        body = json.loads(req.content)
        ground = "index" in body["response_format"]["json_schema"]["schema"]["properties"]
        generations.append("ground" if ground else "tool")
        if os.getenv("REAL_QWEN") == "1":
            async with httpx.AsyncClient(trust_env=False) as actual:
                return await actual.post(app.BASE + "/chat/completions", json=body, timeout=28)
        answer = {"index": "0"} if ground else {"tool": "recommend"}
        return ok(choices=[dict(message={"content": json.dumps(answer)}, finish_reason="stop")])
    if path == "/api/public/ingestion":
        traces.append(json.loads(req.content)["batch"])
        return ok(errors=[])
    assert req.method == "GET"
    reads.append(path)
    if path.startswith("/internal/screenings/"):
        assert req.headers["Authorization"] == "Bearer " + token
        movie = films[int(path.endswith("12"))]
        first = movie == films[0]
        sessions = [
            dict(
                starts=tomorrow.replace(hour=h).isoformat(),
                format="2D",
                price=p,
                key=movie["id"] + str(i),
                taken=[15],
                venue=v,
            )
            for i, (h, p, v) in enumerate(
                [
                    (18, 150, "South Cinema"),
                    (20, 300, "South Cinema"),
                    (21, 280, "North Cinema"),
                    (19, 250, "South Cinema"),
                ]
            )
        ]
        return ok(
            film=movie,
            sessions=sessions,
            expiresAt=tomorrow.isoformat(),
            genres=["Thriller" if first else "Comedy"],
            languages=["Tamil"],
            cast=[],
            directors=[],
            synopsis="A detective chases a killer. Final twist."
            if first
            else "Friends take a beach vacation.",
            minutes=None,
            released="2025-05-01",
        )
    if path.endswith("/search/movie"):
        return ok(results=[dict(id=11, title=films[0]["title"], release_date="2025-05-01")])
    if path.endswith("/movie/11"):
        return ok(
            credits={"cast": [{"name": "Actor One", "character": "Inspector"}]},
            external_ids={"wikidata_id": "Q111"},
            imdb_id="tt111",
        )
    if path.endswith("/w/api.php"):
        if req.url.params["props"] == "claims":
            return ok(
                entities={
                    "Q111": {"claims": {"P57": [{"mainsnak": {"datavalue": {"value": {"id": "Q222"}}}}]}}
                }
            )
        return ok(entities={"Q222": {"labels": {"en": {"value": "Director Two"}}}})
    if path.endswith("/v3/search"):
        return ok(
            items=[
                {
                    "id": {"videoId": "example1234"},
                    "snippet": {"title": "The Red File Trailer", "publishedAt": "2025"},
                }
            ]
        )
    if path.endswith("/v3/videos"):
        return ok(items=[{"status": {"embeddable": True}}])
    if path.endswith("/interpreter"):
        return ok(
            elements=[
                dict(tags={"name": "North Cinema"}, lat=13.08, lon=80.27),
                dict(tags={"name": "South Cinema"}, lat=12.99, lon=80.28),
            ]
        )
    raise AssertionError(path)


async def exercise():
    global offline
    from concierge import install
    from fastapi import FastAPI

    tested = FastAPI()
    install(tested, PrivateCache(), app.complete, token, app.capacity)
    async with (
        httpx.AsyncClient(transport=httpx.MockTransport(intercept)) as external,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=tested), base_url="http://qa") as http,
    ):
        tested.state.client = app.app.state.client = external
        headers = {"Authorization": "Bearer " + token}

        outcomes = []

        async def ask(question, **extra):
            payload = dict(city="chennai", question=question, films=films, session=session)
            res = await http.post("/concierge", json={**payload, **extra}, headers=headers)
            assert res.status_code == 200, res.status_code
            out = res.json()
            assert out["memory"] and out["retrieval"] == "pgvector", out
            assert out["mode"] == ("rules" if offline else "qwen"), out
            assert "payment" not in out and "order" not in out
            if not offline:
                outcomes.append(out["tool"])
            return out

        probe = await http.post("/film", json={})
        assert probe.status_code == 401
        ask1 = await ask("Find a Tamil thriller tomorrow after 6 pm under ₹300")
        assert {r["price"] for r in ask1["choices"]} == {250, 280} and len(ask1["choices"]) == 2
        assert (await ask("Nearest one"))["locate"]
        near = await ask("Nearest one", location=[13.08, 80.27])
        assert near["choices"][0]["key"] == "MV112"
        facts = await ask(
            "Story without spoilers and cast", fields=["synopsis", "cast", "directors", "imdb"]
        )
        for field in ["detective", "Actor One", "Director Two", "7.5"]:
            assert field in facts["answer"], facts
        assert "twist" not in facts["answer"]
        assert (await ask("Trailer"))["play"]
        seats = (await ask("Show me two adjacent seats"))["choices"][0]
        a, b = seats["seats"]
        assert a + 1 == b and a % 6 != 0 and 15 not in [a, b] and seats["key"] == "MV112"
        assert (await ask("Book them"))["choices"][0] == seats
        assert len([p for p in reads if p.endswith("/movie/11")]) == 1
        memory = await app.redis.get(schema + ":conversation:" + session)
        assert "13.08" not in memory and "question" not in memory
        assert not pick_seats(list(range(1, 37)), 2)
        assert len(traces) == 7 and "13.08" not in str(traces) and "Story without" not in str(traces)
        assert all(len(batch) == 3 for batch in traces)
        print(
            "PASS · multi-turn LangGraph, Redis memory, time and price, nearest consent, cast, trailer, two seats, trace privacy"
        )
        assert (await ask("Recommend a suspenseful detective film"))["id"] == "MV11"
        expected = ["discover", "nearest", "nearest", "facts", "trailer", "seats", "seats", "recommend"]
        assert outcomes == expected, outcomes
        matches = sum(
            batch[0]["body"]["metadata"]["predicted"] == expected[i] for i, batch in enumerate(traces)
        )
        print(
            f"Tool evaluation on {len(outcomes)} scripted turns · raw model {matches}/{len(outcomes)}, final routes {len(outcomes)}/{len(outcomes)}"
        )
        assert "ground" in generations, generations
        print(
            "PASS · MiniLM and pgvector semantic rank, constrained evidence selection, model calls",
            len(generations),
            "(real Qwen)" if os.getenv("REAL_QWEN") == "1" else "(fixture model)",
        )
        offline = True
        assert (await ask("Two seats"))["tool"] == "seats"
        extra = [dict(id=f"MV{n}", title=f"Film {n}", language="Tamil") for n in range(13, 18)]
        assert (await ask("Find a Tamil film tomorrow under ₹100", films=films + extra))["more"]
        assert not (await ask("Check more movies", films=films + extra))["more"]
        assert reads[-1].endswith("/MV17")
        print("PASS · provider failure, rules fallback and paging across the city catalog")


async def main():
    library.initialize()
    with connect() as db:
        db.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    try:
        with patch.object(library, "connect", isolated):
            dataset()
            await exercise()
    finally:
        await app.redis.aclose()
        with connect() as db:
            db.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


if __name__ == "__main__":
    asyncio.run(main())
