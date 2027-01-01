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

The lab wrapper selects the Mac image build, project triploom-agent, loopback port 8093 and a separate database volume. Use it instead of bare Compose for this lab. Setup checks the model hash. Internet access is required for dependencies, Ubuntu packages and the llama.cpp GitHub release. Stop the lab with `sh lab down` to keep its database. If memory is tight, stop older local AI containers first. The development cookie name includes the local port to avoid replacing the V2 login.

Open http://localhost:8093, create an account, keep the recovery code private and open **Shop**. Ask “Which garden can I visit in Kyoto?” Check the source, choose **Get guide**, enter a fictional email address and use the displayed Docker command in a terminal. Enter the code within 5 minutes. Select **Simulate payment** and download the 12-stop text guide. Reopen Shop after sign-in to download it again. Prices for guides are INR. Activity estimates inside them are USD.

## Configure external tests

The local default stores an OTP in a short-lived file in the web container's tmpfs. This is a developer inbox. It does not verify email ownership. Database proofs use a keyed digest and lock out after five failed attempts. A newer challenge invalidates the previous one. Verification is for checkout, separate from login. For actual inbox verification use your own recipient address and add both Resend settings below to the private .env. Use a verified sender authorized by your provider. Sending email may incur fees.

    RESEND_API_KEY=your_private_key
    OTP_FROM=verified-sender@your-domain.example

To exercise Razorpay Payment Links, add both test settings from your dashboard. Keep the secret on the server. Do not paste credentials in chat or commit them.

    RAZORPAY_KEY_ID=rzp_test_your_id
    RAZORPAY_KEY_SECRET=your_test_secret

After any change run `sh lab up -d --wait web`. Confirm **Razorpay test mode**, verify checkout, open **Pay on Razorpay**, use provider test instruments, then return and choose **Check payment**. Never enter card details or codes into the assistant. The gateway fetches status using authenticated HTTPS and checks link ID, reference, currency, amount and amount paid. It never accepts a browser claim of successful payment. Simulator and Razorpay entitlements are separated. Live keys are rejected. Both checkout paths require local development mode. The local checkout is for test transactions only.

After a timeout during creation, reopen Shop and choose **Check payment**. The gateway looks up the original reference. If no matching link exists, inspect the test dashboard before intervening. A permanently failed creation can leave a creating order requiring operator reconciliation. Do not invent a payment or keep creating new links. This release uses manual reconciliation. A live rollout needs signed webhook ingestion, durable retry and reconciliation jobs, refund and tax handling, audited data retention and security review. Local account deletion cascades to test orders. Provider records remain outside the application.
