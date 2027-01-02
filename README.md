# Triploom V5 · Local box office

Try passwordless email sign-in and Razorpay Standard Checkout with your own **test** account. Your Mac runs the app on port 8094. You can try a movie reservation or unlock a downloadable travel guide.

**No money moves. A seat belongs only to this local database. A Triploom test receipt cannot admit anyone to a cinema.** Public listings do not give us permission to allocate an exhibitor's seats. This build rejects production mode and live keys.

```mermaid
flowchart LR
    U["Browser"] --> W["Node.js gateway"]
    W --> P[("PostgreSQL 17")]
    W --> E["Resend email OTP"]
    W --> D["District public listings"]
    W --> R["Razorpay test Orders and Payments"]
    U --> C["Embedded Razorpay checkout"]
    C --> R
    W --> A["Python AI planner"]
    A --> L["Local Qwen"]
    A --> J["Java travel catalog"]
```

## Set up your private test

1. Open [Resend API keys](https://resend.com/api-keys) and create a sending key. For an initial personal test, use the email associated with that account and the default sender `onboarding@resend.dev`. To send from your own domain, [verify it](https://resend.com/domains) first. This build deliberately allows only your configured recipient.
2. In the [Razorpay dashboard](https://dashboard.razorpay.com/), switch to **Test Mode**. Get your test key ID and matching secret under account settings and API keys. Check that auto-capture is enabled for test payments. Triploom checks for captured payments and leaves authorizations pending.
3. Start Docker Desktop. In your existing Triploom folder, switch to V5 if needed and update the branch. The editor can open before Docker is running.

```bash
cd ~/DevOps/triploom-live
git fetch origin
git switch learn/v5-box-office
git pull --ff-only
python3 office.py --edit
```

On macOS this opens the private `.env.office` in TextEdit. On other systems open the printed path in a plain-text editor. Paste values after each equals sign, one per line. Save with Command-S on your Mac. Keep the file as plain text with the original name.

| Field | Value |
| --- | --- |
| BOX_LOGIN_EMAIL | Your Resend account email for the first test |
| BOX_OTP_FROM | Keep `onboarding@resend.dev` unless you have a verified sender |
| BOX_RESEND_KEY | Resend sending key beginning with `re_` |
| BOX_KEY_ID | The complete Razorpay Test Mode **Key ID** beginning with `rzp_test_` |
| BOX_KEY_SECRET | **Key Secret** paired with that ID |

Run the launcher after saving. It checks the fields before starting Docker and adds private OTP and webhook secrets if missing.

```bash
python3 office.py && open http://localhost:8094
```

Use `python3 office.py --edit` again to change one value. It preserves existing settings. Use `--init` to create the file without opening an editor, or `--validate` to check formatting and generate missing internal secrets without starting Docker. Provider acceptance still requires a real email and test checkout. Keep `.env` for the database and local model.

For a new installation, clone this branch into that directory before running the launcher. You need Python 3.10+, Docker Compose 2.24.4+ and an internet connection. The launcher reuses the current folder's model, Docker project and database when present. **V4 stops serving on this port during the update.** V4 password accounts stay in the database. V5 email identities are separate, so their history starts empty. The upgrade adds tables and columns. Keep the previous .env and take a database backup if the local data matters.

The settings file is plaintext, Git-ignored and restricted to your account (mode 600). Keep screen sharing off while editing. Anyone with Docker access can inspect container environment variables. Never share the files, keys, OTPs, cookies, `docker inspect` output or rendered Compose config. The optional legacy `python3 office.py --configure` replaces all settings via terminal prompts and rotates the generated secrets.

```bash
python3 office.py --check
sh lab ps
```

Look for **PASS Triploom V5**. The startup check verifies application mode and connectivity. It does not send mail or create payment orders. If you see username/password sign-in or “Confirm test payment” you are using the [V4 practice profile](V4.md). Running the old launcher without .env.office selects that profile. Use `python3 office.py` for V5. The practice cinema and walks are disabled in V5 to isolate the payment flow.

## Verify the entire flow

- Choose **Sign in** and enter the configured address. Read the actual six-digit email in your inbox. Codes expire in five minutes, stop working after five incorrect attempts and can only be used once. Wait a minute between requests. There is a 12 per day per inbox limit for login messages. Resend limits also apply.
- Choose a city and a priced screening. The show details are published data from [District](https://www.district.in/movies/). The 36-seat map is a simulation. Choose a seat, then select **Pay with Razorpay · Test** before the five-minute hold ends.
- Use only [Razorpay test instruments](https://razorpay.com/docs/payments/payments/test-card-details/). The checkout opens inside Triploom using the official SDK. Some provider authentication methods may require a separate bank verification step. Never use real card details or a real banking OTP.
- Check the ticket icon for your receipt and payment history. Compare the amount, receipt and captured status with the test dashboard. If the browser closed, use **Check status**. No webhook tunnel is needed for this check.
- Under **Shop**, choose a guide, verify the same email with a fresh checkout OTP and complete a test payment. Verify that the download becomes available. A pending or failed payment cannot unlock a guide.
- Try closing checkout, a failed test payment, reopening a pending order and signing out. Check that the app keeps the correct state and previous sessions cannot access orders after logout.

## How payment confirmation works

The browser never sets the price. The server looks up the current authenticated user's purchase or unexpired seat hold, reserves one checkout row and creates a Razorpay test order in INR paise. Repeated requests reuse that order. For an uncertain provider response it looks up the original receipt instead of blindly creating a second order.

The checkout callback is checked using the stored order ID and HMAC signature. The gateway independently fetches the payment from Razorpay and checks the payment ID, order, currency, amount and captured state before committing the receipt and entitlement together. A late capture for an expired or reassigned seat goes to **review**. It cannot take someone else's seat. A payment reflecting a refund revokes access on the next reconciliation. There is no automatic refund submission. Resolve review items using the test dashboard.

The optional signed webhook is `POST /hooks/razorpay`. It validates raw request bytes with BOX_WEBHOOK_SECRET, deduplicates by event type and payment, and verifies the payment using the same gateway API. Supported events are payment.captured, order.paid, payment.refunded and refund.processed. Razorpay cannot reach localhost directly. No public endpoint or webhook is registered by this installer. Test webhook handling with the isolated suite below. For local checkout use the callback and manual status check.

## Reproduce the engineering checks

```bash
node --test tests/config.mjs tests/listings.mjs tests/payments.mjs
k6 run tests/local-visits.js
```

The k6 test visits the local home page, anonymous session endpoint and PostgreSQL connectivity check 1,000 times with 25 virtual users. It never calls any listing, AI, mail or payment provider. It measures read traffic only.

For the integration suite, use Node 24.7+, install web dependencies with `(cd web && npm ci --ignore-scripts)`, and set PGHOST, PGPORT, PGUSER and PGPASSWORD privately for a **disposable** PostgreSQL database named `officeqa`. Its role needs schema creation rights or ownership of the active schema. The suite writes fixture records. Use a clean test database for repeated runs to avoid throttling. Browser mode also requires Playwright and Chromium on the test machine.

```bash
NODE_ENV=development PGDATABASE=officeqa node tests/office.mjs
NODE_ENV=development PGDATABASE=officeqa BROWSER_QA=1 node tests/office.mjs
```

These tests replace outbound APIs and the checkout SDK with local fixtures. Provider acceptance requires the inbox and dashboard checks above.

## Before a public pilot

Obtain contractual movie inventory, ticket issuance, cancellation, reconciliation and refund capabilities from an exhibitor or ticketing partner. Get licensed listings and artwork. Verify the email sending domain and capacity, complete merchant activation, set up HTTPS and private secret storage, implement customer support, privacy, deletion and refund workflows, and review compliance requirements. Validate signed webhook delivery, scheduled reconciliation, alerting and backup restoration in staging. Load-test authenticated booking under contention with controlled inventory and failure injection. Ramp up gradually after reviewing real results. Current listings, seat simulation, local email allowlist and test payment receipts are unsuitable for public sales.
