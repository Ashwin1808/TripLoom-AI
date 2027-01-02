"""Bounded read-only cinema adapters. Never pass user prompts, IDs or GPS to vendors."""

import asyncio
import hashlib
import json
import math
import os
import re
import unicodedata
from urllib.parse import urlencode

import library
from prometheus_client import Counter

events = Counter("triploom_movie_source", "Source calls and cache hits", ["source", "result"])
UA = "TriploomCinema/6.0 (+https://github.com/Ashwin1808/TripLoom-AI)"
TMDB = "https://api.themoviedb.org/3"
WIKI = "https://www.wikidata.org/w/api.php"
VIDEO = re.compile(r"^[a-zA-Z0-9_-]{11}$")
CENTRES = {
    "chennai": (13.08, 80.27),
    "pune": (18.52, 73.85),
    "kochi": (9.97, 76.28),
    "ahmedabad": (23.02, 72.57),
    "bengaluru": (12.97, 77.59),
    "coimbatore": (11, 76.96),
    "delhi-ncr": (28.61, 77.2),
    "goa": (15.49, 73.82),
    "hyderabad": (17.39, 78.49),
    "jaipur": (26.91, 75.79),
    "kolkata": (22.57, 88.36),
    "madurai": (9.93, 78.12),
    "mumbai": (19.07, 72.88),
    "mysuru": (12.3, 76.64),
}


def norm(value):
    return "".join(ch for ch in unicodedata.normalize("NFKC", value or "").casefold() if ch.isalnum())


def image(path, width):
    if path and re.fullmatch(r"/[A-Za-z0-9_-]+\.(?:jpg|png|webp)", path):
        return f"https://image.tmdb.org/t/p/w{width}" + path


async def cache_get(cache, key):
    try:
        if cache:
            raw = await cache.get(key)
            if raw:
                return json.loads(raw)
    except Exception:
        events.labels("redis", "read_error").inc()


async def cache_put(cache, key, value, ttl):
    try:
        if cache:
            await cache.set(key, json.dumps(value, ensure_ascii=False), ex=ttl)
            return True
    except Exception:
        events.labels("redis", "write_error").inc()
    return False


class Sources:
    def __init__(self, client, cache):
        self.client, self.cache = client, cache

    async def get(self, name, url, params, headers=None, ttl=21600):
        key = "provider:" + name + ":" + hashlib.sha256((url + urlencode(params)).encode()).hexdigest()
        data = await cache_get(self.cache, key)
        if data is not None:
            events.labels(name, "cached").inc()
            return data
        try:
            async with self.client.stream(
                "GET", url, params=params, timeout=4, headers={"User-Agent": UA, **(headers or {})}
            ) as r:
                r.raise_for_status()
                raw = bytearray()
                async for part in r.aiter_bytes():
                    raw.extend(part)
                    if len(raw) > 3000000:
                        raise ValueError()
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError()
            events.labels(name, "ok").inc()
        except Exception:
            events.labels(name, "error").inc()
            data, ttl = {}, 90
        await cache_put(self.cache, key, data, ttl)
        return data

    async def tmdb(self, title, year):
        token = os.getenv("TMDB_TOKEN")
        if not token:
            return {}
        headers = {"Authorization": "Bearer " + token}
        search = await self.get(
            "tmdb",
            TMDB + "/search/movie",
            {"query": title, "include_adult": "false", **({"primary_release_year": year} if year else {})},
            headers,
        )
        hits = [
            r
            for r in search.get("results", [])
            if not r.get("adult")
            and norm(title) in (norm(r.get("title")), norm(r.get("original_title")))
            and (not year or (r.get("release_date") or "").startswith(year))
        ]
        if len(hits) != 1 or not isinstance(hits[0].get("id"), int):
            return {}
        details = await self.get(
            "tmdb",
            TMDB + "/movie/" + str(hits[0]["id"]),
            {"append_to_response": "credits,videos,external_ids,recommendations"},
            headers,
        )
        if not details or details.get("adult"):
            return {}
        credits = details.get("credits", {})

        def people(rows, role):
            return [
                {"name": p["name"], "role": p.get(role), "photo": image(p.get("profile_path"), 185)}
                for p in rows
                if p.get("name")
            ][:18]

        crew = [
            p
            for p in credits.get("crew", [])
            if p.get("job")
            in (
                "Director",
                "Writer",
                "Original Music Composer",
                "Screenplay",
                "Director of Photography",
                "Producer",
                "Editor",
            )
        ]
        videos = [
            v["key"]
            for v in details.get("videos", {}).get("results", [])
            if v.get("site") == "YouTube"
            and v.get("type") == "Trailer"
            and v.get("official")
            and VIDEO.fullmatch(v.get("key", ""))
        ]
        return dict(
            synopsis=details.get("overview"),
            minutes=details.get("runtime"),
            released=details.get("release_date"),
            genres=[g["name"] for g in details.get("genres", [])],
            cast=[p["name"] for p in credits.get("cast", [])[:18]],
            actors=people(credits.get("cast", []), "character"),
            directors=[p["name"] for p in crew if p.get("job") == "Director"],
            crew=people(crew, "job"),
            imdb_id=details.get("imdb_id"),
            qid=details.get("external_ids", {}).get("wikidata_id"),
            backdrop=image(details.get("backdrop_path"), 780),
            art=image(details.get("poster_path"), 342),
            recommendations=[
                r["title"]
                for r in details.get("recommendations", {}).get("results", [])
                if r.get("title") and not r.get("adult")
            ][:6],
            trailer=videos[0] if videos else None,
        )

    async def wiki(self, title, year, qid):
        async def query(**params):
            return await self.get(
                "wikidata", WIKI, {"format": "json", "language": "en", **params}, ttl=86400
            )

        if not qid and year:
            found = await query(action="wbsearchentities", search=title, limit=6)
            hits = [
                r
                for r in found.get("search", [])
                if norm(r.get("label")) == norm(title)
                and year in r.get("description", "")
                and "film" in r.get("description", "").lower()
            ]
            if len(hits) == 1:
                qid = hits[0]["id"]
        if not qid or not re.fullmatch(r"Q\d+", qid):
            return {}
        result = await query(action="wbgetentities", ids=qid, props="claims")
        claims = result.get("entities", {}).get(qid, {}).get("claims", {})

        def values(prop):
            return [
                e["mainsnak"]["datavalue"]["value"]
                for e in claims.get(prop, [])
                if e.get("rank") != "deprecated" and "datavalue" in e.get("mainsnak", {})
            ]

        groups = {"cast": "P161", "directors": "P57", "genres": "P136", "countries": "P495"}
        ids = {
            field: [x["id"] for x in values(prop)[:10] if isinstance(x, dict) and "id" in x]
            for field, prop in groups.items()
        }
        keys = [k for keys in ids.values() for k in keys]
        labels = (
            (await query(action="wbgetentities", ids="|".join(keys), props="labels", languages="en")).get(
                "entities", {}
            )
            if keys
            else {}
        )
        facts = {
            field: [
                labels[k]["labels"]["en"]["value"]
                for k in group
                if "en" in labels.get(k, {}).get("labels", {})
            ]
            for field, group in ids.items()
        }
        return {**facts, "imdb_id": next(iter(values("P345")), None)}

    async def youtube(self, title, year, video):
        token = os.getenv("YOUTUBE_API_KEY")
        if not token:
            return video
        if not video and year:
            hits = await self.get(
                "youtube",
                "https://www.googleapis.com/youtube/v3/search",
                {
                    "part": "snippet",
                    "q": title + " " + year + " official trailer",
                    "type": "video",
                    "videoEmbeddable": "true",
                    "maxResults": 5,
                    "regionCode": "IN",
                    "safeSearch": "strict",
                },
                {"X-Goog-Api-Key": token},
                86400,
            )
            video = next(
                (
                    v["id"]["videoId"]
                    for v in hits.get("items", [])
                    if norm(title) in norm(v["snippet"]["title"])
                    and "trailer" in v["snippet"]["title"].lower()
                    and year in v["snippet"].get("publishedAt", "")[:4]
                ),
                None,
            )
        if video and VIDEO.fullmatch(video):
            data = await self.get(
                "youtube",
                "https://www.googleapis.com/youtube/v3/videos",
                {"part": "status,contentDetails", "id": video},
                {"X-Goog-Api-Key": token},
            )
            if not data:
                return video
            for row in data.get("items", []):
                region = row.get("contentDetails", {}).get("regionRestriction", {})
                if (
                    row["status"].get("embeddable")
                    and "IN" not in region.get("blocked", [])
                    and "IN" in region.get("allowed", ["IN"])
                ):
                    return video

    async def enrich(self, movie, full=True):
        out = dict(movie, sources=["District"])
        title = movie["film"]["title"]
        # Local listings often append the original release year for revivals.
        revival = re.fullmatch(r"(.+?)\s+\(((?:19|20)\d\d)\)", title)
        if revival:
            title = revival[1]
        year = (movie.get("released") or "")[:4]
        if revival:
            year = revival[2]
        year = year if year.isdigit() and len(year) == 4 else ""

        def merge(values, source):
            if any(values.values()):
                out["sources"].append(source)
                for k, v in values.items():
                    if v and not out.get(k):
                        out[k] = v

        try:
            tmdb = await self.tmdb(title, year)
            merge(tmdb, "TMDB")
            if len(tmdb.get("synopsis") or "") > len(out.get("synopsis") or ""):
                out["synopsis"] = tmdb["synopsis"]
            if len(tmdb.get("cast", [])) > len(out.get("cast", [])):
                out["cast"] = tmdb["cast"]
            if full or not out.get("genres"):
                merge(await self.wiki(title, year, out.get("qid")), "Wikidata")
            if os.getenv("VECTOR_HOST"):
                rating = await asyncio.to_thread(library.rating, title, year, out.get("imdb_id"))
                if rating:
                    merge(
                        {
                            "imdb": rating,
                            "minutes": rating["minutes"],
                            "genres": (rating["genres"] or "").split(",") if rating["genres"] else [],
                        },
                        "IMDb",
                    )
        except Exception:
            out["partial"] = True
        if full:
            out["trailer"] = await self.youtube(title, year, out.get("trailer"))
            if out["trailer"]:
                out["sources"].append("YouTube")
        return out

    async def cinemas(self, city):
        lat, lon = CENTRES[city]
        query = f'[out:json][timeout:8];nwr["amenity"="cinema"]["name"](around:35000,{lat},{lon});out center 600;'
        data = await self.get("osm", "https://overpass-api.de/api/interpreter", {"data": query}, ttl=86400)
        return [
            (r["tags"]["name"], r.get("center", r))
            for r in data.get("elements", [])
            if r.get("tags", {}).get("name")
        ]


def distance(show, cinemas, location):
    point = show.get("geo")
    if not point:
        matches = [
            c for name, c in cinemas if len(norm(name)) >= 6 and norm(show["venue"]).startswith(norm(name))
        ]
        point = matches[0] if len(matches) == 1 else None
    if point and "lat" in point and "lon" in point:
        a, b, c, d = map(math.radians, [location[0], location[1], point["lat"], point["lon"]])
        return round(
            12742
            * math.asin(
                min(
                    1,
                    math.sqrt(
                        math.sin((a - c) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((b - d) / 2) ** 2
                    ),
                )
            ),
            1,
        )
