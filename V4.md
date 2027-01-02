# Triploom V4 · Cinema listings and local AI

Find films and published screening times in 14 Indian cities. Compare theatres, ask the movie guide and complete a simulated reservation entirely inside Triploom. District supplies public listings. Triploom maintains its own local seat map and test receipts. No cinema admission or payment is issued.

For an existing V4 checkout, run the following from the same folder. Keep your private .env and database volume. The web service adds the studio_seats table on startup.

```bash
git pull --ff-only origin learn/v4-live
sh lab up --build --wait
python3 start.py --check
```

## Start on a Mac

Open Docker Desktop and wait for the engine to start. Use Git, Python 3.10+ and Docker Compose 2.24.4+. For a first clone, run

```bash
mkdir -p ~/DevOps
cd ~/DevOps
git clone --branch learn/v4-live https://github.com/Ashwin1808/TripLoom-AI.git triploom-live
cd triploom-live
python3 start.py
```

With a ZIP, extract it and run `python3 start.py` in the folder containing this file. After startup, open [Triploom on port 8094](http://localhost:8094). The launcher keeps V4 in the separate Compose project `triploom-live` with volume `triploom-live_pgdata`. Your previous V3 installation uses port 8093. Use the same V4 directory for later starts. Preserve its private `.env` with its database.

The launcher checks for an existing installation, validates local model weights and reuses Qwen from common earlier Triploom folders when available. Otherwise it downloads about 986 MB. The initial build needs internet access. The Mac configuration builds llama.cpp from a verified release. Use `sh lab` so Docker includes this override.

## Try a screening

1. Choose Chennai or Bengaluru. Press **/** to search by title. Filters use the primary language and rating displayed on the provider card. Your city and bookmarks stay in this browser profile.
2. Open **Showtimes**. Search by theatre or filter for after 6 pm. Compare the date, time in IST, venue, format and listed price. Select a priced show, sign in and choose one of 36 simulated seats. A seat is held for five minutes or until showtime, whichever comes first. Confirm the test payment or release the hold. Reopen the ticket icon to find your holds and test receipts.
3. Sign in to **Ask Triploom**. Ask for the story of a listed film, then “Who directed it?” or “Cheapest show”. Try “Compare” with two exact movie titles. The assistant remembers the selected movie in the current tab until refresh, city change or logout. Source details vary by title.
4. For the original simulated checkout, open [Booking lab](http://localhost:8094/?mode=practice). The label above the film banner identifies practice inventory. Local accounts, seat locks and the database work here. Test purchases have no admission value. [Shop checkout and OTP guide](CHECKOUT.md).

## How a request travels

```mermaid
flowchart LR
    B["Browser"] --> W["Node.js gateway"]
    W --> D["District public movie and screening metadata"]
    W --> DB[("PostgreSQL accounts, trips and practice bookings")]
    W --> P["Python planner"]
    P --> L["Local Qwen via llama.cpp"]
    P --> J["Java travel catalog"]
```

The live tab reads public structured data on District city and film pages when requested. The gateway validates the city, movie ID, event status, timestamps and published prices. It shares simultaneous requests, caches city results for five minutes and showtimes for 90 seconds, and backs off for 30 seconds on source errors. Reloads during a cache window can return the same data. The interface shows the fetch time, hides expired showtimes and offers a refresh. It never substitutes the practice feed during an outage.

Direct factual answers come from listing metadata. For interpretive questions the local model receives the retrieved film facts and the question. Check its answer against the expandable evidence. For recommendations the Python agent asks Qwen to choose from up to 24 candidate titles and receives a constrained index. The server verifies sessions and applies price and time filters to the chosen movie. A catalog fallback is labeled separately if the model is unavailable. The model cannot take payment, place a hold on a cinema seat or see a customer's provider account.

### Coverage and limits

Ahmedabad, Bengaluru, Chennai, Coimbatore, Delhi NCR, Goa, Hyderabad, Jaipur, Kochi, Kolkata, Madurai, Mumbai, Mysuru and Pune have listing lookups. The separate travel planner supports 22 destinations including Ooty and Munnar. The earlier 16-film selection from Wikidata lives only in the booking lab. V3 repeated those titles across cities, so 352 was a count of city and film pairs.

This local learning version has no official ticketing partnership. It uses public [District](https://www.district.in/movies/) pages and loads posters directly from their image hosts. Data may change, be incomplete or become unavailable. Only the provider can confirm dates, languages, final prices, fees, seat status and ticket issuance. Review [provider terms](https://www.district.in/policies/terms-of-service) and secure authorized data and inventory access before public or commercial use. External page layouts can change. Do not run load tests against the provider.

## Operate and verify

```bash
python3 start.py --check
sh lab ps
curl -fsS http://localhost:8094/readyz
curl -fsS 'http://localhost:8094/api/live/films?city=chennai'
sh lab logs --tail=30 web planner catalog
```

The readiness endpoint covers local services. The separate live request checks provider access. The counter `triploom_listing_requests_total` records cache hits, successful upstream requests and errors. On failure, check the first startup error or wait for the provider cooldown and refresh. Keep credentials, codes and cookies private.

Pause with `sh lab stop`, resume with `sh lab up --wait` and rebuild after code changes with `sh lab up --build --wait`. If 8094 is occupied, use `TRIPLOOM_AI_PORT=8095 python3 start.py` and keep that setting for subsequent commands.

### Docker ran out of network subnets

If the first V4 start failed on `triploom-live_outbound` with “all predefined address pools have been fully subnetted”, the images may have built successfully. Docker needs a subnet for each bridge. V4 now uses four bridges. Web and planner communicate over the project’s default bridge, which also provides internet access. PostgreSQL, catalog and inference each remain on a separate internal network.

For the original six-network checkout that failed during network creation, run these commands from the V4 folder in order. Run the first command before updating so Compose knows the old network names.

```bash
sh lab down &&
git pull --ff-only origin learn/v4-live &&
sh lab up --no-build --wait &&
python3 start.py --check
```

This targets only the `triploom-live` project and retains the database volume and built images. Keep the existing `.env` and model files. If images are missing, use `python3 start.py`. If allocation still fails, inspect `docker network ls` and `docker compose ls -a` before deciding which projects to take offline.

### Native booking checks

PostgreSQL enforces one seat per screening through a unique constraint. A conditional upsert lets another customer claim an expired hold. Confirmation checks ownership and expiration. These tables are independent of the original practice cinema.

With V4 running locally, run `BASE_URL=http://127.0.0.1:8094 python3 tests/studio.py` to race two disposable accounts for the same seat and verify only one succeeds. The test needs an upcoming, priced screening for the first title in Chennai.

### Tests

With Node.js 24 run `node --test tests/listings.mjs` for deterministic parsing, failure and cache checks. For an opt-in external smoke test, use a running local Qwen stack with Python Playwright and Chromium installed. It creates a disposable local account and tests the in-app seat map and checkout. It needs the featured title to have a published upcoming show. Availability may change.

```bash
BASE_URL=http://127.0.0.1:8094 WITH_MODEL=1 python3 tests/live_browser.py
BASE_URL=http://127.0.0.1:8094 WITH_MODEL=1 python3 tests/boxoffice.py
```

## Branch guide

| Branch | Purpose |
| --- | --- |
| [learn/v3-app](https://github.com/Ashwin1808/TripLoom-AI/tree/learn/v3-app) | Original application-only V3 with local practice screenings |
| [release/v3-cinema](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v3-cinema) | Cinema redesign with the complete reference infrastructure |
| [release/v2-commerce](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v2-commerce) | Travel planner, guides, purchase OTP and test payments |
| [release/v1-platform](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v1-platform) | Travel platform with the Mac inference fix |
| [gitops/v3](https://github.com/Ashwin1808/TripLoom-AI/tree/gitops/v3) | Standalone Helm and Argo CD manifest snapshot with placeholder production settings |
| [archive/v3-classic](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/v3-classic) | Cinema before the UI redesign |
| [archive/platform-original](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/platform-original) | Exact original platform ZIP revision before the Mac fix |
| [archive/travel-ai](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/travel-ai) | Initial private travel planner with local inference |
| [archive/travel-chatbot](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/travel-chatbot) | Original three-service chatbot |

The existing `main` and `triploom-agent` branches keep their original histories. Use separate folders for earlier versions so each installation keeps its own configuration and database. Use learn/v4-live for current listings.

## Data and licenses

### Booking lab artwork and interface

Press **/** to search by film, language or genre. Use the calendar to choose a date in the selected city’s time zone. The city and watchlist are saved in this browser and are shared by people using this browser profile. Tickets belong to the signed-in account. The film guide queries the selected city and date, independently of the gallery filters.

Setup tries to save 16 posters and four feature images from [TMDB](https://www.themoviedb.org/) and [MetaHub](https://www.metahub.space/) for this local exercise. The URLs are in [web/art/sources.json](web/art/sources.json). Requests go directly from setup to those services. The lab serves its cached posters locally. Photos and posters belong to their respective owners. Triploom has no affiliation with TMDB or MetaHub. Review rights and provider terms or replace the artwork with licensed files before public deployment.

To skip image downloads, run `TRIPLOOM_ART=off python3 setup.py`. Unavailable images use the film title and release year. Cached images remain on disk in web/art. Rerun setup and rebuild web after connectivity returns. CI skips the image downloads. The interface uses [Inter](web/Inter-OFL.txt) under the SIL Open Font License.

### Forecasts and models

Weather comes from [Open-Meteo](https://open-meteo.com/), cached for up to 30 minutes and saved as a dated snapshot. For commercial use check their API terms and use a licensed endpoint or set WEATHER=off. The free public endpoint is for noncommercial use. Map links open Google Maps when clicked.

Model sources are the [1.5B](https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF) and [7B](https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF) quantizations of Qwen2.5 Instruct. Setup pins the revisions and SHA-256 checksums. Weights are downloaded separately.

### Photo sources

Unsplash images bundled for offline use under the [Unsplash license](https://unsplash.com/license) · [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) · [Kyoto](https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e) · [Paris](https://images.unsplash.com/photo-1502602898657-3e91760cbb34) · [Rome](https://images.unsplash.com/photo-1552832230-c0197dd311b5).
