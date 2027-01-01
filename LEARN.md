# Operate Triploom in 30 days

Use 60–90 minutes per session. Write down one prediction before touching the stack. Keep the command, actual result, explanation and rollback in a private lab journal. This is a portfolio project. Describe the things you personally ran in interviews. Start applying in week one.

## Your first hour

Start with the [Mac setup](README.md). In the same checkout run the following.

```bash
git branch --show-current
git rev-parse --short HEAD
sh lab ps
export BASE_URL=http://127.0.0.1:8093
curl -fsS "$BASE_URL/readyz"
curl -fsS "$BASE_URL/api/cinema?city=chennai&day=1" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(len(d["cities"]),len(d["shows"]),d["provider"])'
```

Expect **triploom-agent**, five core containers, a local model with hosted false, and **22 16 sandbox** on the default checkout. The count of every container on your laptop is irrelevant to this check. The Compose project name scopes the inspection. If the root page looks old, verify the port, branch and image rebuild before changing the code.

### Follow one ticket

Choose Chennai, tomorrow and **Vikram**. Sign in, select a seat and leave it held. In the browser Network panel locate the POST ending in /hold. Keep cookies and credentials private. Within two minutes inspect PostgreSQL.

```bash
sh lab exec -T db psql -U triploom -d triploom <<'SQL'
SELECT d.title, d.city, b.seat, b.state, b.expires > now() AS active,
       d.paise, p.status AS settlement
FROM bookings b JOIN departures d ON d.id=b.departure
LEFT JOIN ticket_payments p ON p.id=b.id
WHERE d.film IS NOT NULL ORDER BY b.created DESC LIMIT 5;
SQL
```

Before payment expect a held row without a settlement. Complete the sandbox checkout and repeat the query. Expect confirmed and paid, with 29900 paise for ₹299. If time runs out, the seat can become available before an expired row is marked expired. The next hold lazily updates expired rows. Spot the difference between time-based availability and the stored state.

### Race for the last seat

    BASE_URL=http://127.0.0.1:8093 python3 tests/drop.py

A barrier launches 16 holds for a free eight-place walk. The server locks that departure with SELECT FOR UPDATE, checks expiry against the database clock and allocates a place. Unique indexes prevent two active bookings for the same seat and two places for one account. The request key makes a repeat delivery return the original result. One winner cancels and all eight losers race for that same released seat. Check the invariant yourself.

    sh lab exec -T db psql -U triploom -d triploom -c "SELECT departure,seat,count(*) FROM bookings WHERE state='confirmed' OR (state='held' AND expires>now()) GROUP BY departure,seat HAVING count(*)>1;"

Expect no rows. The test removes its accounts. The in-test assertions prove the race outcome before cleanup. A deliberate 409 conflict is a business response. A second successful sale for one seat is a correctness incident even when HTTP availability looks perfect. A per-screening lock keeps different screenings independent. It can bottleneck a blockbuster release. Measure contention before choosing per-seat locks or a waiting room.

### Break the planner and recover

Use a local disposable V3 stack. The following drill briefly stops only its planner and restarts it in a finally block. It needs two authentication slots. The gateway limits observed IPs to 25 auth attempts per ten minutes. Wait for the displayed timer if you have recently run several tests.

    BASE_URL=http://127.0.0.1:8093 DRILL=1 python3 tests/agent.py
    sh lab logs --tail=25 web planner

A run should transition to retry, then running and done. Two submits with one key create one saved trip. The API can return 202 before the model finishes. The SQL worker uses SKIP LOCKED to claim jobs across replicas. Its lease allows abandoned work to be reclaimed. Checking the attempt when saving prevents an old worker overwriting a newer result. Inference may run twice. The saved result must stay unique. If you interrupt the drill by killing the shell, use `sh lab start planner` and check /readyz.

## Daily programme

| Day | Do the work | Show the result |
|---|---|---|
| 1 | Follow the ticket exercise above. Inspect the session cookie attributes without copying its value. | Explain which service knows the price. |
| 2 | Run the contention exercise. Inspect seat_once and traveler_once in web/schema.sql. | Sketch two simultaneous holds and where the loser waits. |
| 3 | Inspect sh lab config --services and each Dockerfile. Compare builder and runtime stages, UID and files copied. | Explain how Compose DNS resolves planner from web. |
| 4 | Compare /healthz, /serving and /readyz. Stop and restart the planner during the drill. | Demonstrate that inventory still works without Qwen. |
| 5 | Run the [OTP replay and digital guide exercise](SHOP.md). Read web/shop.mjs and tests/provider-flow.mjs. | Explain why failed OTP attempts must commit, and why payment amount comes from SQL. |
| 6 | Run WITH_MODEL=1 BASE_URL=http://127.0.0.1:8093 python3 tests/cinema.py. Inspect the /cinema FastAPI route and model output schema. | Show how SQL limits the candidate set and verifies the final seat count. |
| 7 | Run the two k6 workloads in [the evidence guide](evidence/v3/README.md). Record CPU and memory via docker stats --no-stream. | Present a p95, error rate, throughput and dropped-start count with methodology. |
| 8 | Run the million-event temporary SQL exercise in SHOP.md. | Compare sequential scan and index scan with actual buffers. |
| 9 | Run bash ops/experiments/restore.sh while idle. Inspect the excluded session, quota, OTP and queue data. | Record duration and explain how excluding jobs affects recovery. |
| 10 | Run sh lab observe up --build --wait. Visit localhost:9093/targets and localhost:3093. Use admin and GRAFANA_PASSWORD from your private .env. | Verify both targets and query the latency histogram. |
| 11 | Make a trip request. Inspect the web, Python and Java spans in Tempo and look up the corresponding logs in Loki. | Explain the slowest span and why child durations cannot simply be added. |
| 12 | Use promtool test rules rules.test.yml inside ops/monitoring. Read the alert expressions. | Explain the difference between an alert rule and a delivered notification. |
| 13 | Start Kind using [DELIVERY.md](DELIVERY.md). Inspect deployments, services, the DB StatefulSet, PVC and endpoints. | Explain scheduling, readiness and persistent data. |
| 14 | Run bash ops/experiments/rollout.sh before installing Argo. Look for ImagePullBackOff during the failure. | Explain how maxUnavailable 0 and maxSurge 1 protect a rolling update and when they stall. |
| 15 | Render helm template triploom deploy/triploom -n triploom. Find resource requests, limits, probes, network policies and PDBs. | Explain why a network policy needs an enforcing CNI. |
| 16 | Compare autoscaling in deploy/eks.yaml and the optional KEDA template. Calculate maximum SQL connections as replicas × pool size plus rollout headroom. | Explain why adding planners alone cannot increase single-model throughput. |
| 17 | Install Argo CD using the Kind script. Watch desired and observed replicas converge. | Keep the relevant logs and sync status. |
| 18 | Run bash ops/gitops-check.sh. Read the wrong-registry and incomplete-release cases. | Demonstrate a Git revert restoring all three image digests. |
| 19 | Run bash ops/monitor-kind.sh. Generate cinema traffic and open Triploom Film Club. | Save a dashboard screenshot with traffic and p95. |
| 20 | Query kube_pod_container_status_restarts_total. Compare a replaced pod with a restarted container. | Explain why pod deletion alone may never fire the restart alert. |
| 21 | Inspect the two Actions workflows and their failure logs. Trace how a failing test blocks release. | Identify the SHA used to pin each action and the minimum permissions. |
| 22 | Read sonar-project.properties and the quality job. Configure a test SonarQube project if available. | Explain why scanning without waiting for a quality gate would allow a bad release. |
| 23 | Review Trivy findings, ignore-unfixed and CycloneDX output. Scan one local image with trivy image if installed. | Explain the tradeoff between blocking and documenting an unpatched CVE. |
| 24 | Inspect OIDC trust in infra/aws/delivery.tf and the Cosign identity. Review the optional Kyverno Audit policy. | Explain tags, digests, signatures, and why Audit allows an unsigned image. |
| 25 | Run Terraform format, init without backend, validate and mocked tests in [infra/aws](infra/aws/README.md). | Draw two AZs, the NAT path, ingress, private database and trust boundary. |
| 26 | Estimate EKS, EC2, RDS, NAT, storage, public IP, logs, model and egress cost for 24 hours. | List single points of failure and write a teardown checklist. |
| 27 | With a separately authorized sandbox, review a real plan and bootstrap prerequisites. Otherwise inspect the mocked plan assertions. | Explain what evidence would establish a live AWS deployment. |
| 28 | Practice a release decision using the runbook. Simulate a price bug after a healthy rollout. | Name the compensating action and what reverting Git cannot undo. |
| 29 | Repeat a load run three times at the same rate and write a one-page incident report. | Record timeline, impact, evidence, cause, mitigation, and a regression check. |
| 30 | Record a 90-second demo of the customer journey, one failure and one recovery. | Publish a measured portfolio claim and a link to the branch. |

## Capacity and interview practice

One million daily active users × 20 HTTP requests per day gives about 231 requests per second on average. An assumed 10× peak gives about 2,315 requests per second. If 1% of peak arrivals require AI and each request takes 15 seconds, roughly 347 AI requests would be in progress at steady state without queueing. A model capable of two active requests and a queue capped at 24 cannot serve that workload. A few busy screenings will concentrate writes even when aggregate traffic seems low.

Measure anonymous listings, authenticated seat reads, payment status and model turns independently. Partition a test by popular screenings, measure lock waits and admission rejections, and agree on a queue deadline. Consider a CDN for static content, a ticket waiting room, a shared availability cache, connection limits, additional model capacity and backpressure. Keep a transaction as the authority for every sale. Re-run the experiment after each change.

A useful interview answer starts with the constraint. “I needed to avoid selling the same place twice. I raced 16 sessions for eight places, then eight for the final released place. I checked the result with a unique index and an HTTP concurrency test.” Use that statement after reproducing the test. Record the actual run and state that it was a local lab.
