# V6 verification record

This record covers a development run in a shared Linux workspace. It is a starting point for a repeatable Mac lab. Results depend on hardware, network, caches, source availability and model choice.

## Tested with local services

- The gateway and planner ran as local processes with a Java 21 catalog, PostgreSQL, Redis, pgvector, the pinned MiniLM encoder and Qwen2.5 1.5B via a local llama.cpp container. The launcher verified matching V6 assets, checkout, ticket page and planner. The seven-service Compose configuration validated. A complete fresh Compose build on Docker Desktop and Qwen 7B remain unverified.
- A snapshot returned films for all 14 configured cities. Chennai returned 21 listings. Two sampled movies exposed cast, runtime, trailer IDs and venue coordinates. Counts and showtimes change. This smoke check did not test every movie or venue.
- A Chromium session opened a current Chennai listing, asked for the story and cast, followed up with two seats and saw C3 and C4. It held and released the pair in a disposable local database at a quoted ₹118.86 total. The email endpoint was intercepted and there was no payment.
- Two separate test users raced overlapping seat ranges in one screening. PostgreSQL granted one hold and the other request received HTTP 409. The tests also reject cross-row blocks and changed prices. This checks correctness for that race. It is not a high-concurrency booking benchmark.

## AI evaluation

`tests/agent6.py` used local Redis, MiniLM, pgvector and nine real model completions. Screening data and provider responses were deterministic fixtures. In one run, Qwen selected the expected tool on 5 of 8 scripted turns. The final routing logic selected it on 8 of 8. These are eight known cases, including a second nearest request with consent. They do not estimate general chatbot accuracy.

Assertions check the price and time boundary, one-time location use, grounded facts, a shortened premise, a verified trailer ID from fixtures, an adjacent pair, continuity on “Book them”, search paging, a model outage and excluding prompts and coordinates from the Langfuse payload. A small gzipped IMDb fixture exercised the COPY import, rating join and rollback. The full public dataset was not downloaded.

## Local read benchmark

`k6 run tests/local-visits.js` used 25 virtual users sharing 1,000 iterations. Each requested `/`, `/api/me` and `/serving` on loopback against the Node gateway with a local PostgreSQL database.

| Metric | One development run |
| --- | ---: |
| Successful checks | 3,000 / 3,000 |
| Failed HTTP requests | 0 |
| Median request duration | 9.38 ms |
| p95 request duration | 35.31 ms |
| Maximum request duration | 973.37 ms |

This short test excludes browser assets, authentication, chatbot inference, live listings, payments and ticket delivery. It does not demonstrate capacity for 1,000 simultaneous people or any particular production traffic level.

## Provider and browser checks

The settings checks and Node tests passed. Browser automation covered review publishing, rating distribution, spoiler controls, edits, deletion, trailer iframe creation and closing, a proposed pair, single and multi-seat test checkout, PDF download, ticket history and sign-out. Layout widths included 320, 390, 768 and 1440 pixels. The payment tests also covered wrong amounts, invalid signatures, retries, replay, refunds, late payments, expired codes and an older ticket.

Razorpay, Resend, WhatsApp, the YouTube player and keyed metadata or tracing services were intercepted in automated tests. Live playback and acceptance by the user's configured accounts require separate verification. No real messages, charges, tickets, cloud deployment or AWS resources were created.

Run the tests described in [README](README.md) and [the learning guide](LEARN.md) to collect fresh local evidence before quoting numbers in an interview.
