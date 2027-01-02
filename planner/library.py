"""Private, rebuildable movie index. No order DB credentials in this service."""

import csv
import gzip
import hashlib
import json
import os
import re
import shutil
import tempfile
import urllib.request
from functools import lru_cache
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

DDL = """
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS passages(
  film text PRIMARY KEY, fingerprint text NOT NULL, passage text NOT NULL,
  embedding vector(384) NOT NULL, indexed timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS titles(
  imdb text PRIMARY KEY, title text NOT NULL, year int,
  minutes int, genres text, rating real, votes int
);
CREATE INDEX IF NOT EXISTS titles_match ON titles(lower(title),year);
"""


def connect():
    return psycopg.connect(
        host=os.environ["VECTOR_HOST"],
        port=os.getenv("VECTOR_PORT", "5432"),
        dbname="cinema",
        user="cinema",
        password=os.environ["VECTOR_PASSWORD"],
        connect_timeout=3,
        options="-c statement_timeout=6000",
        row_factory=dict_row,
    )


def initialize():
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(640001)")
        db.execute(DDL)


def rating(title, year, imdb):
    with connect() as db:
        if imdb:
            return db.execute("SELECT * FROM titles WHERE imdb=%s", (imdb,)).fetchone()
        if year:
            rows = db.execute(
                "SELECT * FROM titles WHERE lower(title)=lower(%s) AND year=%s LIMIT 2", (title, int(year))
            ).fetchall()
            if len(rows) == 1:
                return rows[0]


@lru_cache(maxsize=1)
def encoder():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    ort.disable_telemetry_events()
    base = Path(os.environ.get("ENCODER_DIR", "/encoder"))
    tokenizer = Tokenizer.from_file(str(base / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    return tokenizer, ort.InferenceSession(
        str(base / "model_quantized.onnx"), options, providers=["CPUExecutionProvider"]
    )


def embed(texts):
    import numpy as np

    tokenizer, model = encoder()
    batch = tokenizer.encode_batch(texts)
    inputs = {
        key: np.array([getattr(b, attr) for b in batch], dtype=np.int64)
        for key, attr in (
            ("input_ids", "ids"),
            ("attention_mask", "attention_mask"),
            ("token_type_ids", "type_ids"),
        )
    }
    tokens = model.run(None, {i.name: inputs[i.name] for i in model.get_inputs()})[0]
    mask = inputs["attention_mask"][..., None]
    pooled = (tokens * mask).sum(1) / mask.sum(1).clip(min=1)
    return (pooled / np.linalg.norm(pooled, axis=1, keepdims=True).clip(min=1e-9)).tolist()


def retrieve(question, documents):
    """Rank only currently listed, eligible films. Never embed private chat into the index."""
    if not documents:
        return []
    with connect() as db:
        known = {
            r["film"]: r["fingerprint"]
            for r in db.execute(
                "SELECT film,fingerprint FROM passages WHERE film=ANY(%s)", (list(documents),)
            )
        }
        changes = []
        for key, passage in documents.items():
            signature = hashlib.sha256(passage.encode()).hexdigest()
            if known.get(key) != signature:
                changes.append((key, signature, passage))
        query, *vectors = embed([question] + [r[2] for r in changes])
        for row, vector in zip(changes, vectors):
            db.execute(
                """INSERT INTO passages(film,fingerprint,passage,embedding) VALUES (%s,%s,%s,%s::vector)
                ON CONFLICT(film) DO UPDATE SET passage=excluded.passage,embedding=excluded.embedding,
                fingerprint=excluded.fingerprint,indexed=now()""",
                (*row, json.dumps(vector)),
            )
        return db.execute(
            """SELECT film,passage FROM passages WHERE film=ANY(%s)
            ORDER BY embedding <=> %s::vector,film""",
            (list(documents), json.dumps(query)),
        ).fetchall()


def import_imdb(folder):
    """Stream two official TSVs through COPY, then publish a complete snapshot atomically."""

    def number(value):
        return int(value) if value.isdigit() else None

    initialize()
    with connect() as db:
        db.execute("SET LOCAL statement_timeout='60min'")
        db.execute("SELECT pg_advisory_xact_lock(640002)")
        db.execute("CREATE TEMP TABLE incoming (LIKE titles INCLUDING INDEXES)")
        db.execute("CREATE TEMP TABLE scores (imdb text PRIMARY KEY,rating real,votes int)")
        for dataset, table, columns in [
            ("basics", "incoming", "imdb,title,year,minutes,genres"),
            ("ratings", "scores", "imdb,rating,votes"),
        ]:
            with (
                gzip.open(folder / f"title.{dataset}.tsv.gz", "rt", encoding="utf8") as f,
                db.cursor() as c,
            ):
                reader = csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
                with c.copy(f"COPY {table} ({columns}) FROM STDIN") as copy:
                    for r in reader:
                        key = r["tconst"]
                        if not re.fullmatch(r"tt\d+", key):
                            raise ValueError("Invalid IMDb ID")
                        if dataset == "ratings":
                            copy.write_row((key, float(r["averageRating"]), int(r["numVotes"])))
                        elif r["titleType"] == "movie" and r["isAdult"] == "0":
                            copy.write_row(
                                (
                                    key,
                                    r["primaryTitle"],
                                    number(r["startYear"]),
                                    number(r["runtimeMinutes"]),
                                    None if r["genres"] == r"\N" else r["genres"],
                                )
                            )
        updated = db.execute(
            "UPDATE incoming i SET rating=s.rating,votes=s.votes FROM scores s WHERE s.imdb=i.imdb"
        )
        if not updated.rowcount:
            raise ValueError("No matching IMDb ratings. Existing snapshot preserved.")
        db.execute("DELETE FROM titles")
        return db.execute("INSERT INTO titles SELECT * FROM incoming").rowcount


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--personal-use", action="store_true", required=True)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir="/library") as tmp:
        for name in ["title.basics.tsv.gz", "title.ratings.tsv.gz"]:
            print("Downloading", name, flush=True)
            with (
                urllib.request.urlopen("https://datasets.imdbws.com/" + name, timeout=120) as src,
                open(Path(tmp) / name, "wb") as out,
            ):
                shutil.copyfileobj(src, out)
        print("Imported movie rows", import_imdb(Path(tmp)))
