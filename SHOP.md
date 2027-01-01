# Triploom Commerce · operator lab

You own the release for a travel shop. Customers can plan a trip, search travel notes and download a field guide after test checkout. The exercise uses three application services. Java serves the trip catalog, Python runs model calls, and Node owns authentication, retrieval, checkout and entitlements. PostgreSQL 17 persists accounts, conversations, offers, orders and search data. Qwen runs on a local inference server.

## Start on a Mac

Use a new folder with Docker Desktop, Compose 2.24.4+ and Python 3.10+. Keep the previous project and .env intact. If the previous folder is a sibling named triploom, the following optional step saves the 986 MB download.

    mkdir -p models
    cp -n ../triploom/models/qwen.gguf models/qwen.gguf

From the new folder run

    python3 setup.py
    sh lab up --build --wait
    sh lab ps
    curl -fsS http://localhost:8093/readyz

The lab wrapper selects the Mac image build, project triploom-agent, loopback port 8093 and a separate database volume. Use it instead of bare Compose for this lab. Setup checks the model hash. Internet access is required for dependencies, Ubuntu packages and the llama.cpp GitHub release. Stop the lab with `sh lab down` to keep its database. If memory is tight, stop older local AI containers first. Your browser shares localhost cookies across ports, so use a private window to isolate the new login.

Open http://localhost:8093, create an account, keep the recovery code private and open **Shop**. Ask “Which garden can I visit in Kyoto?” Check the source, choose **Get guide**, enter a fictional email address and use the displayed Docker command in a terminal. Enter the code within 5 minutes. Select **Simulate payment** and download the 12-stop text guide. Reopen Shop after sign-in to download it again. Prices for guides are INR. Activity estimates inside them are USD.

## Configure external tests

The local default stores an OTP in a short-lived file in the web container's tmpfs. This is a developer inbox. It does not verify email ownership. Database proofs use a keyed digest and lock out after five failed attempts. A newer challenge invalidates the previous one. Verification is for checkout, separate from login. For actual inbox verification use your own recipient address and add both Resend settings below to the private .env. Use a verified sender authorized by your provider. Sending email may incur fees.

    RESEND_API_KEY=your_private_key
    OTP_FROM=verified-sender@your-domain.example

To exercise Razorpay Payment Links, add both test settings from your dashboard. Keep the secret on the server. Do not paste credentials in chat or commit them.

    RAZORPAY_KEY_ID=rzp_test_your_id
    RAZORPAY_KEY_SECRET=your_test_secret

After any change run `sh lab up -d --wait web`. Confirm **Razorpay test mode**, verify checkout, open **Pay on Razorpay**, use provider test instruments, then return and choose **Check payment**. Never enter card details or codes into the assistant. The gateway fetches status using authenticated HTTPS and checks link ID, reference, currency, amount and amount paid. It never accepts a browser claim of successful payment. Simulator and Razorpay entitlements are separated. Live keys are rejected. Both checkout paths require local development mode. Helm/AWS deployment does not enable checkout.

After a timeout during creation, reopen Shop and choose **Check payment**. The gateway looks up the original reference. If no matching link exists, inspect the test dashboard before intervening. A permanently failed creation can leave a creating order requiring operator reconciliation. Do not invent a payment or keep creating new links. This release uses manual reconciliation. A live rollout needs signed webhook ingestion, durable retry and reconciliation jobs, refund and tax handling, audited data retention and security review. Local account deletion cascades to test orders. Provider records remain outside the application.

## Five interview labs for a DevOps engineer

### 1. Prove the release works

Use disposable accounts, local Qwen, simulation and the developer inbox. Run each command from the project root.

    BASE_URL=http://127.0.0.1:8093 python3 tests/shop.py
    sh lab exec -T web node --input-type=module < tests/provider-flow.mjs
    sh lab logs --tail=25 web planner

The first test uses real inference and PostgreSQL. Two simultaneous submissions use one OTP. One should succeed and the other should fail. Trace the PostgreSQL UPDATE lock, DELETE and INSERT in web/shop.mjs. Explain why returning an error inside the transaction by throwing would roll back the attempt counter. The second test mocks external HTTP in a separate Node process while using the same database. It sends no email or payment. With Node 24.7+ and dependencies installed in web, run `node tests/payments.mjs` for malformed provider response checks.

### 2. Diagnose a slow customer-history query

    sh lab exec -T db psql -U triploom -d triploom < ops/scale.sql

Read the two EXPLAIN ANALYZE plans. The temporary table contains one million synthetic events across 50,000 shopper IDs and disappears when psql exits. These are generated events, not live customers or orders. In the recorded Linux run, the scan discarded 999,980 rows and took 152.553 ms. The index on shopper and descending time allowed an early stop after 10 records in 0.082 ms. One run is sensitive to cache and machine load. Repeat it and record the range, buffer reads and storage cost. Try `-v events=2000000` after psql to double the test. Explain why index maintenance increases write costs. See evidence/shop-index.txt.

### 3. Trace the RAG pipeline and break inference

The build script ops/guides.py snapshots the same JSON used by Java. Run it after catalog edits and rebuild. During startup web/db.mjs loads 72 passages into PostgreSQL. The shop uses English full-text search with a GIN index, lexical ranking, city and free-entry filters. The planner receives up to four matching passages and a question. The model selects a source and generates a short answer. The server validates the index and returns the original note with its citation. A small dataset may use a sequential scan even with a GIN index. There is no vector database. Generated text can be wrong. The model has no authority to charge money or change prices. In hosted mode, questions and retrieved passages go to OpenAI.

    sh lab stop inference
    curl -i http://localhost:8093/readyz
    curl -i http://localhost:8093/serving

Ask the same shop question. Expect a catalog citation instead of generation. Check that previously paid downloads still work. Explain why monitored dependency readiness can fail while the web gateway keeps serving purchases. Restore inference and verify the AI label returns.

    sh lab up -d --wait inference
    curl -fsS http://localhost:8093/readyz

### 4. Investigate a pending payment

    sh lab exec -T db psql -U triploom -d triploom -c "SELECT provider,status,count(*),min(created) FROM purchases GROUP BY provider,status;"

Compare the count before and after payment. Explain how a browser timeout differs from a payment failure. Draw the transitions from creating to pending to paid. Write a runbook for a growing number of old pending orders. Include user impact, a provider health check, a safe reconciliation plan and evidence of recovery. Never include credentials or OTPs in screenshots.

### 5. Plan a safe delivery

Use PLATFORM.md and LEARN.md for the existing monitoring, Kubernetes and AWS exercises. Keep the separate lab project and port in mind. Define a checkout availability target, a separate inference latency target and a maximum age for unreconciled payments. Use the existing triploom_requests_total and triploom_duration_seconds metrics by route. A 200 catalog fallback can hide model failure, so also inspect planner model failures. Before a rollout, test a database restore in isolation and explain why reverting a container alone cannot reverse a schema change. For AWS, estimate cost before provisioning and keep live checkout disabled.

Interview deliverable — submit a one-page deployment diagram, the two SQL plans, one outage timeline, a rollback command and a statement of what you actually measured. Describe this as portfolio work. Never translate synthetic rows into concurrent users or years of employment.
