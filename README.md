# Triploom

A travel chatbot for choosing what to do with a few days and a fixed activity budget. Plan two stops per day in Kyoto, Paris or Rome. Change your mind without rebuilding the trip from scratch.

## First run

Install Docker Desktop with Compose v2, open a terminal in this directory and run

    docker compose up --build --wait

Open http://localhost:8080. Ask **Paris for 3 days, food, $45**. Then try **more nature**, **make it free** and **2 days**. Check that the city stays the same. Save the latest trip on this browser or print it. Saving again replaces the previous trip.

    docker compose ps
    python3 tests/check.py
    python3 tests/load.py
    docker compose down

Tests run from the project directory and need Python 3.10+. If port 8080 is occupied, use PORT=8090 before the Compose command and BASE_URL=http://127.0.0.1:8090 before each test command on macOS or Linux.

### Run each service separately

For learning, open three terminals at the project root. Use Java 21 JDK, Python 3.12 and Node.js 24. No package install or API key is required.

| Terminal | Command | Responsibility |
|---|---|---|
| 1 | `java catalog/Catalog.java` | Serve the city catalog on 8082 |
| 2 | `python3 planner/app.py` | Interpret trip requests and optimize routes on 8081 |
| 3 | `node web/server.mjs` | Serve the UI and forward chat requests on 8080 |

Use Ctrl+C in each terminal when done. The native and Compose versions share the same default web port.

## Follow a request

    Browser → Node.js POST /api/chat → Python POST /plan → Java GET /cities/paris
                                                 ↓
                                     Search within the budget
                                                 ↓
                            Browser ← Node.js ← itinerary and preferences

Try the public endpoint directly.

    curl -i http://localhost:8080/api/chat -H 'Content-Type: application/json' -d '{"message":"Paris 2 days food $40"}'

Send the returned state with a follow-up.

    curl http://localhost:8080/api/chat -H 'Content-Type: application/json' -d '{"message":"Make it free","state":{"city":"paris","days":2,"budget":40,"interest":"food"}}'

The browser carries the preferences. Any replica can handle a follow-up. Java loads 36 sample activities from JSON at startup. Python extracts a city, a duration of 1–3 days, one main interest and a whole-dollar cap. Defaults are two days, balanced interests and $60. It searches every valid pair of stops in each neighborhood, discards over-budget combinations and ranks the rest by interest, variety, featured paid stops and cost. Two free options per neighborhood guarantee a feasible route. At three days the search considers 6 × 6 × 6 routes. A much larger catalog would need pruning or a different algorithm.

This is a rules-based chatbot with constrained search. Unrecognized phrasing can be ignored. It has no language model, travel booking, live prices, user accounts or server-side history. Prices are illustrative USD estimates for listed activities per person. Check opening hours and actual costs before travel. A future model could extract preferences while the planner continues to verify all costs.

## Operations

Only the web port is published in Compose, on loopback. Service DNS names come from Compose. The gateway sets a 3.5 second planning timeout and limits payloads to 4 KiB. Python waits up to two seconds per catalog socket operation. The gateway logs request ID, status and elapsed time without chat text.

| Web endpoint | How to interpret it |
|---|---|
| /healthz | Gateway process answers |
| /readyz | Planner can reach the catalog |
| /metrics | Per-process chat totals by HTTP status, reset on restart |

GitHub Actions runs the Compose stack and contract checks on push and pull request once hosted on GitHub. The load script sends 300 requests using five workers and reports throughput and p95. It stops on failure. Results measure one small local workload.

See [the learning plan](LEARN.md) for the first experiment, AWS design and portfolio notes.

### Photo sources

Unsplash images bundled for offline use under the [Unsplash license](https://unsplash.com/license) · [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) · [Kyoto](https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e) · [Paris](https://images.unsplash.com/photo-1502602898657-3e91760cbb34) · [Rome](https://images.unsplash.com/photo-1552832230-c0197dd311b5).

## Optional browser tests

In a Python virtual environment run `pip install playwright`, `python -m playwright install chromium` and `python tests/browser.py`. Set CHROMIUM to an existing Chromium executable to use it instead. These checks test the desktop and mobile layouts, a budget revision, local saving and a new typed trip.
