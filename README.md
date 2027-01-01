# Triploom V3 · Cinema, city trips and a local AI guide

[Start the 30-day lab](LEARN.md) · [Measurements](evidence/v3/README.md) · [CI runs](https://github.com/Ashwin1808/TripLoom-AI/actions?query=branch%3Atriploom-agent) · [Release runbook](DELIVERY.md) · [AWS](infra/aws/README.md)

Can twenty people compete for the same seat while an AI service is offline? Triploom lets you operate the system that answers that question. Three application services share a local lab with PostgreSQL and a real Qwen model.

```mermaid
flowchart LR
    U["Browser"] --> W["Node.js gateway<br/>Sessions, inventory, payments"]
    W --> D[("PostgreSQL 17<br/>Holds, orders, agent jobs")]
    W --> P["Python agent<br/>Retrieval and tools"]
    P --> J["Java 21 catalog<br/>264 activities"]
    P --> L["llama.cpp · Qwen"]
    P -. optional .-> Weather["Open-Meteo"]
    F["Wikidata snapshot"] --> D
    W -. test only .-> R["Razorpay"]
    W & P --> M["Prometheus"] --> G["Grafana"]
    CI["GitHub Actions<br/>Tests, Trivy, release gates"] --> H["Helm desired state"]
    H --> A["Argo CD"] --> K["Kind lab or optional EKS"]
    K --> W
```

![Triploom local cinema showing the film guide, languages, prices and times](evidence/v3/cinema.png)

## Start on macOS

Use Docker Desktop with Compose 2.24.4+, Python 3.10+ and Git. Start from a fresh checkout. This project uses a separate database, Compose project and local cookie name. The previous V2 project can stay on port 8092. Stop V2 first if memory is tight.

```bash
mkdir -p ~/DevOps
cd ~/DevOps
git clone --branch triploom-agent https://github.com/Ashwin1808/TripLoom-AI.git triploom-v3
cd triploom-v3
mkdir -p models
if [ -f ~/Downloads/TripLoom-AI/models/qwen.gguf ]; then
  cp -n ~/Downloads/TripLoom-AI/models/qwen.gguf models/
fi
python3 setup.py
sh lab up --build --wait
sh lab ps
curl -fsS http://localhost:8093/readyz
open http://localhost:8093
```

Setup generates private credentials and verifies the model, downloading roughly 986 MB when required. Keep the new .env private. The launcher builds the llama.cpp runtime from a checksum-verified release to handle denied GHCR pulls. Use `sh lab stop` to pause and `sh lab up --wait` to resume. To update this checkout, run `git pull --ff-only`, `python3 setup.py` and `sh lab up --build --wait`. Always keep the same .env with its database.

## Try the product

1. **Movies** defaults to tomorrow so all 16 films are available. Choose Chennai and use **Sign in → Create a new account**. Save the one-time recovery code. Open **Ask Triploom** (the gold sparkle on small screens) and enter **Find a Tamil film under ₹300**. Open the result, pick a seat, approve the test payment, refresh and open **My tickets** using the ticket icon. A search can suggest a film. Only the customer can initiate checkout.
2. **Trip planner** accepts **ooty, 2days, $45**, **Bangalore 3 days ₹2000** and the other listed cities. Inspect the proposed stops, compare routes, change a plan to free and open **My trips**. The model can choose up to two route searches. The planner checks prices and totals. The queue survives page reloads. A planning budget covers activities for one person, with a fixed ₹85 per USD approximation.
3. **Shop** sells downloadable practice guides with checkout OTP and PostgreSQL full-text retrieval. Follow [SHOP.md](SHOP.md) for local OTP, optional Resend and Razorpay test credentials. **Walks** runs a separate eight-place contention exercise in Ooty, Jaipur, Goa and Munnar.
4. **First reliability exercise** runs with `BASE_URL=http://127.0.0.1:8093 python3 tests/drop.py`. Expect eight holds, eight conflicts and exactly one winner for the released place. It creates and deletes 16 disposable users. Run once per ten minutes to stay within the shared authentication limit.

## What is real here?

| Component | Boundary |
|---|---|
| Cinema | Wikidata titles, years and runtimes with festival language and genre labels. Local schedules, INR prices, four screens and 24 places per show are simulated. All 22 cities share the programme. All times are local to the selected city. There is no theater partnership or real admission. |
| Data | PostgreSQL stores users, orders, holds and tickets. A rolling week provides at least 2,464 future screenings. The [catalog-only SQL dump](evidence/v3/film-catalog.sql) contains 16 films and zero user records. The normal startup seeds them automatically. |
| Payments | Local sandbox by default. Test keys enable outbound Razorpay Payment Links and server verification. The film checkout and digital guide checkout are separate. Only the latter uses OTP. Production mode disables test checkout and demo inventory generation. |
| AI | Qwen2.5 runs locally. Film search limits the model to database choices. A fresh query verifies availability. When inference fails, the film guide labels its fallback. Travel uses 264 curated stops across 22 destinations, an optional forecast and map links. Prices and access may change. |
| Operations | Compose, Kind and CI are reproducible. The AWS configuration and gated release path require a separately authorized account, services and credentials. No public ticket sales, paid infrastructure or million-user capacity are implied. |

Refresh metadata from the [Wikidata entity API](https://www.wikidata.org/wiki/Wikidata:Data_access) with `python3 ops/films.py`. Review the changes to `web/films.json` and run `sh lab up -d --build web`. The importer replaces the snapshot only after all records validate. Titles, release years and runtimes come from CC0 structured data. A particular cut can have a different duration. See [artwork sources](#cinema-artwork-and-interface) for optional local image caching.

For a complete exercise work through [LEARN.md](LEARN.md) and [DELIVERY.md](DELIVERY.md). [PLATFORM.md](PLATFORM.md) covers the optional traces, logs, model failover and GPU configuration. Older snapshots are available as [V1](https://github.com/Ashwin1808/TripLoom-AI/tree/triploom-platform) and [V2](https://github.com/Ashwin1808/TripLoom-AI/tree/triploom-commerce).

## Alternate Compose profile on port 8080

The following reference uses the standalone Compose defaults for Linux and CI. Mac users can keep the launcher above. Use a separate checkout for the alternate stack.

Use Docker Desktop or Docker Engine with Compose v2, Python 3.10+ and internet access for the first download. Allow several GB for images and weights. Start in the extracted triploom folder. Use a fresh folder if upgrading from version 1. Its browser-only trip is not imported.

    python3 setup.py
    docker compose up --build --wait

On Windows, use Python via `py` if needed. On the first run, setup creates random database passwords and an internal token in .env and downloads a checksum-verified local model. Never publish .env, share the recovery code or paste secrets into chat.

Open **http://localhost:8080**. Choose **Sign in → Create a new account**. Use a username of 3–32 letters, numbers or underscores and a password of 12–128 characters. Save the one-time recovery code in a password manager. Choose **Trip planner** and try the following conversation.

1. Paris 2 days food $45
2. Make it free
3. Which stop would you suggest for a quiet break?

Check the new total. Return through **My trips**. Sign out from **Account**. If you lose your password, use **Sign in → Use recovery code**. A successful reset replaces the code and revokes existing sessions. Losing both the code and the password locks you out. There is no email-based recovery.

    docker compose ps
    docker compose logs --tail=20 web planner
    docker compose down

The named Postgres volume keeps accounts, trips and chat history across restarts. Keep .env with this installation. Regenerating credentials does not update an existing database. Rebuild with the same startup command after code changes. To change the local port, add PORT=8090 to .env, restart and use http://localhost:8090.

### If Docker reports `denied` for the GHCR inference image on macOS

Keep the generated `.env` and verified model. Place [compose.mac.yaml](compose.mac.yaml) next to `compose.yaml` and use Docker Compose 2.24.4 or newer. This override builds the same llama.cpp release (b13810) from checksum-verified Linux binaries for Apple Silicon or Intel. The first build still needs Docker Hub, the Ubuntu package repositories and GitHub Releases.

    docker compose -f compose.yaml -f compose.mac.yaml up --build --wait
    docker compose -f compose.yaml -f compose.mac.yaml ps
    curl -fsS http://localhost:8090/readyz

Open **http://localhost:8090** when the response includes `"ok":true` and `"hosted":false`. The separate `triploom-ai` project starts with its own database. The original project on port 8080 retains its containers and data. Include both `-f` arguments for later Compose commands, including `docker compose -f compose.yaml -f compose.mac.yaml down`. For the HTTP integration test, use `BASE_URL=http://localhost:8090 python3 tests/check.py`. This override covers the primary model. The optional standby in `compose.failover.yaml` still pulls from GHCR.

## Choose a model

| Mode | First command in a new folder | Details |
|---|---|---|
| Local, verified | `python3 setup.py` | Qwen2.5 1.5B Instruct Q4_K_M, 986 MB download. CPU inference via llama.cpp. No API key. |
| Larger local, unverified | `python3 setup.py --large` | Qwen2.5 7B Instruct Q4_K_M, 4.68 GB. Allow at least 8 GB for Docker. Slower CPUs may hit the timeouts. |
| Hosted, unverified | `python3 setup.py --hosted` | Add OPENAI_API_KEY to .env privately before startup. Defaults to gpt-4.1-mini. Requires an API account and may incur charges. |

Then run the Compose command above. For existing installations, stop the stack before switching. Setup leaves existing .env values intact. For 7B run setup with --large and set COMPOSE_PROFILES=local, AI_PROVIDER=local, LOCAL_FILE=qwen7b.gguf, MODEL_SIZE=7B and MAX_INFLIGHT=1. For the default local model switch LOCAL_FILE to qwen.gguf, MODEL_SIZE to 1.5B and MAX_INFLIGHT to 2. For hosted mode remove COMPOSE_PROFILES, set AI_PROVIDER=openai and add the API key. Remove the key from .env when switching back. Only the planner needs that key.

When local, inference stays on the host running Docker. Hosted mode sends the request, selected itinerary, stop notes, weather if available and up to two recent questions to OpenAI. It requests store=false. Review provider data retention and costs before enabling it. Never enter sensitive personal information in a trip request.

## Three application services

| Component | Implementation | Responsibility |
|---|---|---|
| web | Node.js 24, Fastify | Browser application, account security, request limits, private trip history and metrics |
| planner | Python 3.12, FastAPI, HTTPX | Model calls, structured output validation, itinerary search, forecast and advice |
| catalog | Java 21, virtual threads | Read-only activity catalog and planning notes loaded at startup |

PostgreSQL 17 and the local inference runtime are supporting infrastructure. Only the gateway publishes a host port, bound to loopback. Internal networks separate storage, inference and catalog access. The app containers run as non-root with read-only filesystems.

    Browser → Node gateway → PostgreSQL
                      ↓
                Python planner → language model
                      ↓          ↳ Java catalog
                      └─────────→ Open-Meteo

1. The gateway authenticates the session and loads the previous trip by account and trip ID. It rejects stale revisions and checks shared request quotas.
2. The first model call translates language into structured intent. The planner keeps explicit city, duration and budget constraints under application control.
3. The planner gets the catalog and practical notes from Java. It enumerates possible pairs by area, rejects over-budget routes and scores the rest by named stops, interests, variety and cost.
4. The forecast uses fixed city coordinates. After the bounded tool loop, a final model call selects a stop from the returned itinerary and writes advice. If the wording fails heuristic checks, the UI gets the curated note for that stop. Heuristics cannot guarantee factual accuracy. When configured, the standby model can take over after transient provider failures. If all model endpoints fail, the planner returns a service error.
5. The gateway saves the trip and conversation turn in one transaction with a revision check. The UI shows the latest 40 turns. Older messages remain in storage until the trip or account is deleted.

## Verify

Use a local test stack. These commands use disposable accounts and live local inference. Repeated runs can hit the authentication rate limit.

    docker compose exec -T planner python - < tests/routes.py
    python3 tests/check.py
    python3 tests/load.py

The first command feeds the route checks into the planner container in a POSIX shell. In PowerShell use `Get-Content -Raw tests/routes.py | docker compose exec -T planner python -`. The suite covers 1,056 route combinations. The integration test checks sign-in, cross-account isolation, revocation, one-time recovery, budgets, stored chat, stale updates and deletion. The load script measures five sequential generations. It is a latency smoke test. A separate capacity exercise is in [LEARN.md](LEARN.md).

For browser checks, install Playwright in a Python virtual environment, then run `python -m playwright install chromium` and `python tests/browser.py`. CHROMIUM can point to an installed Chromium executable. Use BASE_URL to override the default test address http://127.0.0.1:8080. The GitHub Actions workflow builds the stack, runs route checks and exercises the real local model on push or pull request.

## Security and release scope

- Node hashes passwords using Argon2id with independent random salts, 64 MiB memory and three passes. A separate application role owns its Postgres schema. Session and recovery tokens have 256 random bits and only digests are persisted. Session cookies are HttpOnly, SameSite=Strict and expire in seven days. HTTPS uses the Secure attribute and a __Host- cookie prefix. Production mode rejects an HTTP APP_ORIGIN.
- Mutating API requests require a matching Origin, JSON and X-Triploom set to 1. Trip operations are scoped to the session owner. The gateway sends a bearer credential to the planner. GET /metrics uses a separate bearer credential, METRICS_TOKEN. Do not expose it to the browser.
- Auth limits are 25 attempts per gateway-observed IP and 10 per username per ten minutes. Chat defaults to eight attempts per minute and 40 per 24 hours per user, with 500 attempts globally per 24 hours. Counters include failed planning attempts. A new itinerary normally uses three or four inference requests and may retry against a configured standby. Configure DAILY_LIMIT, GLOBAL_LIMIT and MAX_INFLIGHT to fit capacity and provider limits.
- GET /healthz checks gateway liveness. GET /readyz checks the database, planner, catalog and local model health. Hosted readiness does not call the paid API. Gateway and planner logs use the same request ID. Chat text and credentials are excluded from normal application access logs.
- This is a local release. Before exposing it publicly, use HTTPS, a trusted edge with client-aware rate limits, secret management, encrypted storage and database transport, controlled migrations, backup and restore tests, privacy and retention controls, and a security review. The default direct-peer IP limit may group users behind a proxy. Review provider terms, budget limits and availability. Run sustained workload, failover and model-quality tests. No AWS deployment or million-user capacity has been verified.

## Data and licenses

### Cinema artwork and interface

Press **/** to search by film, language or genre. Use the calendar to choose a date in the selected city’s time zone. The city and watchlist are saved in this browser and are shared by people using this browser profile. Tickets belong to the signed-in account. The film guide queries the selected city and date, independently of the gallery filters.

Setup tries to save 16 posters and four feature images from [TMDB](https://www.themoviedb.org/) and [MetaHub](https://www.metahub.space/) for this local exercise. The URLs are in [web/art/sources.json](web/art/sources.json). Requests go directly from setup to those services. Browser requests stay on the local server. Photos and posters belong to their respective owners. Triploom has no affiliation with TMDB or MetaHub. Review rights and provider terms or replace the artwork with licensed files before public deployment.

To skip image downloads, run `TRIPLOOM_ART=off python3 setup.py`. Unavailable images use the film title and release year. Cached images remain on disk in web/art. Rerun setup and rebuild web after connectivity returns. CI skips the image downloads. The interface uses [Inter](web/Inter-OFL.txt) under the SIL Open Font License.

### Forecasts and models

Weather comes from [Open-Meteo](https://open-meteo.com/), cached for up to 30 minutes and saved as a dated snapshot. For commercial use check their API terms and use a licensed endpoint or set WEATHER=off. The free public endpoint is for noncommercial use. Map links open Google Maps when clicked.

Model sources are the [1.5B](https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF) and [7B](https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF) quantizations of Qwen2.5 Instruct. Setup pins the revisions and SHA-256 checksums. Weights are downloaded separately.

### Photo sources

Unsplash images bundled for offline use under the [Unsplash license](https://unsplash.com/license) · [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) · [Kyoto](https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e) · [Paris](https://images.unsplash.com/photo-1502602898657-3e91760cbb34) · [Rome](https://images.unsplash.com/photo-1552832230-c0197dd311b5).
