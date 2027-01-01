# V3 measurement notes

Single Linux lab with Docker, PostgreSQL 17, three application processes, Qwen2.5 1.5B on CPU and a local k6 client. Other containers shared the host. Public feed tests use one gateway replica. Numbers are short samples subject to warmup, scheduler noise and load-generator limits. Compare multiple runs before making performance claims.

| Workload | Target | Completed | Dropped iterations | HTTP p95 | Threshold outcome |
|---|---:|---:|---:|---:|---|
| [Cinema before caching](cinema-before.txt) | 50/s × 30s | 1,488 | 12 | 113.63 ms | Fail |
| [Cinema after](cinema-after.txt) | 50/s × 30s | 1,501 | 0 | 25.41 ms | Pass |
| [Cinema at twice the target](cinema-100.txt) | 100/s × 30s | 2,999 | 2 | 17.00 ms | Fail |
| [Walks before caching](walks-before.txt) | 50/s × 30s | 1,416 | 85 | 368.86 ms | Fail |
| [Walks after](walks-after.txt) | 50/s × 30s | 1,500 | 0 | 26.20 ms | Pass |

These are public reads. The cinema workload cycles through four cities. It checks 16 shows and capacity bounds. k6 may schedule one extra request at a boundary. The cache stores a shared in-flight promise for up to 750 ms. Reserves, payments and private seat maps go to PostgreSQL. A dropped iteration means the generator could not start a planned iteration. It is possible to have zero failed HTTP requests and miss the arrival target.

    FEED=cinema k6 run --quiet ops/experiments/flash.js
    FEED=cinema RATE=100 k6 run --quiet ops/experiments/flash.js
    k6 run --quiet ops/experiments/flash.js

- [Contention](contention.txt) used 16 accounts for eight free reservations. Eight lost the first round. Only one of those eight secured a released seat. Reproduce with tests/drop.py.
- [Planner outage](recovery.txt) disconnected the planner network during an Ooty request. The job retried and saved a single itinerary. The Mac exercise uses a planner stop and start for an equivalent availability failure. Recovery time depends on CPU and model load.
- [Every seat map](screenings.txt) matched the date, title, price and capacity for 2,464 distinct future screenings. Use BASE_URL=http://127.0.0.1:8093 python3 tests/screenings.py against a fresh local stack.
- [Real-model city checks](all-cities.txt) ran 22 separate Qwen requests, saved the trips and reloaded them from PostgreSQL.
- [Cinema checkout](cinema.txt) used the local model and sandbox. The local browser also [held a seat](checkout.png) and confirmed the ticket persisted after reload.
- [Route tests](routes.txt) cover 22 cities × three durations × four budgets × four interests. The optimizer test uses Java responses directly. Run tests/destinations.py to include live inference, SQL save and re-read.
- [SQL dump](film-catalog.sql) is a data-only PostgreSQL 17 dump of triploom.films. The rows came from Wikidata CC0 structured facts and local programme labels. Restore with psql into an initialized lab schema. Existing QIDs are skipped.
- [Previous million-row query exercise](../shop-index.txt) measured an isolated synthetic event table. It does not simulate a million users.

For each rerun, save the commit, client and server CPU limits, memory, duration, actual throughput, status distribution, tail latency, dropped starts, setup changes and unexpected results. Never publish tokens, customer records, usernames or a full database dump.

## Why a green source scan was insufficient

The [first web image scan](https://github.com/Ashwin1808/TripLoom-AI/actions/runs/53136157677) stopped the workflow. It found three high-severity Alpine package findings and 22 in npm’s bundled tar dependency. The source lockfile had passed. The revised web runtime copies the Node binary and installed application dependencies from the builder, leaving npm in the build stage. The Dockerfiles refresh operating system packages. The original Trivy severity and exit policy stay in place. Re-scan every build as base packages and the vulnerability database change.
