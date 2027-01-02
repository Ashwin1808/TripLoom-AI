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
    curl -fsS http://localhost:8094/readyz

The lab wrapper selects the Mac image build, project triploom-live, loopback port 8094 and a separate database volume. Use it instead of bare Compose for this lab. Setup checks the model hash. Internet access is required for dependencies, Ubuntu packages and the llama.cpp GitHub release. Stop the lab with `sh lab down` to keep its database. If memory is tight, stop older local AI containers first. The development cookie name includes the local port to avoid replacing the V2 login.

Open http://localhost:8094, create an account, keep the recovery code private and open **Shop**. Ask “Which garden can I visit in Kyoto?” Check the source, choose **Get guide**, enter a fictional email address and use the displayed Docker command in a terminal. Enter the code within 5 minutes. Select **Simulate payment** and download the 12-stop text guide. Reopen Shop after sign-in to download it again. Prices for guides are INR. Activity estimates inside them are USD.

## Configure external tests

The local default stores an OTP in a short-lived file in the web container's tmpfs. This is a developer inbox. It does not verify email ownership. Database proofs use a keyed digest and lock out after five failed attempts. A newer challenge invalidates the previous one. Verification is for checkout, separate from login. For actual inbox verification use your own recipient address and add both Resend settings below to the private .env. Use a verified sender authorized by your provider. Sending email may incur fees.

    RESEND_API_KEY=your_private_key
    OTP_FROM=verified-sender@your-domain.example

The V4 Mac launcher explicitly uses in-app simulated payments for the shop and booking lab. Razorpay test keys from older configurations are ignored by this overlay. Previous provider orders stay in the database separately from sandbox orders. Cinema listings use a separate local reservation system. No test purchase grants cinema admission.
