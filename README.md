# Triploom V3 · Local cinema and travel assistant

Start here to learn DevOps with the application. This branch contains the three services, database bootstrap, model setup and tests. The infrastructure reference is on [release/v3-cinema](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v3-cinema). The file `VERSION` records the upstream application commit.

## Start on your Mac

Open Docker Desktop and wait for its engine to start. Use Git, Python 3.10+ and Docker Compose 2.24.4+. Run the following once in Terminal. The new folder keeps your old downloads separate.

```bash
mkdir -p ~/DevOps
cd ~/DevOps
git clone --branch learn/v3-app https://github.com/Ashwin1808/TripLoom-AI.git triploom-local
cd triploom-local
python3 start.py
```

After **PASS**, open [localhost on port 8093](http://localhost:8093). You should see **Interstellar**, **Movies**, **Watchlist** and **Ask Triploom**. V2 can stay on port 8092.

If you downloaded the ZIP, open Terminal inside the extracted folder and run `python3 start.py`. To return to the Git clone later, use `cd ~/DevOps/triploom-local` and `python3 start.py`. The launcher recognizes a matching running UI. To force a rebuild after source changes, run `sh lab up --build --wait` from the original V3 installation.

### What happens on startup

1. The launcher checks for a running V3, then checks Docker, your Compose version, port and database before a new start.
2. It looks for your existing 986 MB Qwen file under Downloads/TripLoom-AI, Downloads/triploom, DevOps/triploom-app and DevOps/triploom-v3. It copies an existing candidate into models. Setup verifies the checksum and downloads the model when necessary.
3. `python3 setup.py` keeps local credentials in a private `.env` and attempts to cache 20 public artwork files. Internet access is required for the first build. Never commit or share the file, your passwords or your recovery code.
4. `sh lab up --build --wait` combines the base configuration with the Mac overlay, which builds the inference container from a verified llama.cpp release. The project name is `triploom-agent`. The dedicated PostgreSQL volume is `triploom-agent_pgdata`.
5. The launcher checks the actual UI files, local model readiness, the 22-city catalog and tomorrow’s Chennai screenings.

### Everyday commands

| Task | Command |
| --- | --- |
| Show the five services | `sh lab ps -a` |
| Check the UI, model and listings without changing anything | `python3 start.py --check` |
| Read the last 30 lines from the application services | `sh lab logs --tail=30 web planner catalog` |
| Pause without deleting the database | `sh lab stop` |
| Resume after a pause | `sh lab up --wait` |
| See all the branches after cloning | `git branch -r` |

If V3 already has a database, keep its matching `.env` in the original V3 installation. Check `docker compose ls -a` to find it. Use that folder and `sh lab up --wait`. Never copy the V2 credentials into V3. If another app owns port 8093, run `TRIPLOOM_AI_PORT=8094 python3 start.py` and use that same port setting for subsequent commands.

If you see an error pulling a llama.cpp image from GHCR, check that you used `python3 start.py` or `sh lab`. A plain `docker compose up` skips the Mac overlay. If a build fails, keep the first error and remove any private values before sharing it.

## Branch guide

| Branch | Purpose |
| --- | --- |
| [learn/v3-app](https://github.com/Ashwin1808/TripLoom-AI/tree/learn/v3-app) | Start locally here and implement the DevOps labs yourself |
| [release/v3-cinema](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v3-cinema) | Cinema redesign with the complete reference infrastructure |
| [release/v2-commerce](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v2-commerce) | Travel planner, guides, purchase OTP and test payments |
| [release/v1-platform](https://github.com/Ashwin1808/TripLoom-AI/tree/release/v1-platform) | Travel platform with the Mac inference fix |
| [gitops/v3](https://github.com/Ashwin1808/TripLoom-AI/tree/gitops/v3) | Standalone Helm and Argo CD manifest snapshot with placeholder production settings |
| [archive/v3-classic](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/v3-classic) | Cinema before the UI redesign |
| [archive/platform-original](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/platform-original) | Exact original platform ZIP revision before the Mac fix |
| [archive/travel-ai](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/travel-ai) | Initial private travel planner with local inference |
| [archive/travel-chatbot](https://github.com/Ashwin1808/TripLoom-AI/tree/archive/travel-chatbot) | Original three-service chatbot |

The existing `main` and `triploom-agent` branches keep their original histories. Use separate folders for earlier versions so each installation keeps its own configuration and database. Only the learning branch includes this startup helper.

## Lesson 1 · Follow one request

1. Read the names in sh lab ps. The web service is the Node.js gateway. It serves the browser, checks login and processes reservations. The Python planner asks the local model for recommendations. The Java catalog supplies travel stops. PostgreSQL (db) and llama.cpp (inference) support those three services.
2. Open Movies on localhost port 8093. Choose Chennai and Tomorrow. Select **Sign in → Create a new account** and save the one-time recovery code privately. Open **Ask Triploom** and type **Find a Tamil film under ₹300**. Look for Vikram at ₹299. Select a seat, use the sandbox checkout, reload, and open My tickets.
3. Open Trip planner and try **ooty, 2days, $45**. Compare the proposed stops, then look in My trips. The AI picks from catalog data. The software checks budgets, seat ownership and totals.

Use these read-only checks to tell what is working.

    curl -fsS http://localhost:8093/healthz
    curl -fsS http://localhost:8093/serving
    curl -fsS http://localhost:8093/readyz

The first checks that the web process answers, the second checks database access, and the third checks the planning dependencies. A green readiness check does not prove a ticket sale worked. That is why you completed the customer journey first.

If a build fails, keep its first error. If a service fails to start, use sh lab ps -a and sh lab logs --tail=30 web planner catalog. Share only the relevant error after removing credentials, email addresses, cookies and codes. Pause with sh lab stop. Resume with sh lab up --wait. The database persists across restarts.

## Product boundaries

All 22 cities have cinema listings, trip planning and a guide. Walks is a separate four-city seat exercise. Titles, years and runtimes use Wikidata CC0 data. Language and genre labels are curated. Showtimes, venues and ticket prices are practice inventory. There is no real admission or live charge. Activity budgets are estimates, using ₹85 per USD. Weather is optional. The guide shop has checkout OTP. Login uses a password and one-time recovery code.

Normal startup loads the film dataset automatically. To refresh the versioned snapshot use python3 ops/films.py, inspect web/films.json and rebuild web. For catalog edits use python3 ops/guides.py and rebuild web and catalog. The database schema is in web/schema.sql. All core services run locally with no paid model key.

[Optional guide checkout and Razorpay test setup](CHECKOUT.md)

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
