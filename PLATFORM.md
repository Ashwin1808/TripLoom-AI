# Triploom platform lab

Start with a single successful customer journey. Then use the trace to explain where time went and what happened during a model failure. Each stage below can be reproduced independently.

## 1. Local stack

**V3 on a Mac** uses `sh lab observe up --build --wait`. Open the app on 8093, Grafana on 3093 and Prometheus on 9093. Use `sh lab observe down` to stop those containers while retaining the application volume. The following plain Compose examples use a different project. Keep each command in the right checkout. The restore exercise now targets V3 by default. For the standard profile run `TEST_COMPOSE=standard bash ops/experiments/restore.sh`.

Use Docker Compose v2 and Python 3.10 or later. A Linux or Docker Desktop machine with 4 or more CPU cores, 12–16 GB RAM and 20 GB free space is a useful starting point for running everything. The model and container images download on first use. Existing users should rerun setup to add monitoring credentials. Keep the default 1.5B model for these tests.

    python3 setup.py
    docker compose -f compose.yaml -f compose.observability.yaml -f compose.failover.yaml up --build -d --wait

The two optional files add monitoring and a second model process. If your laptop is small, run only the first two files. For the application alone use docker compose up --build --wait. Use the same file list for down. Removing volumes also removes persisted data.

| Local URL | What to do |
|---|---|
| http://localhost:8080 | Register, save the one-time code, then request Paris for 2 days with food under $45 |
| http://localhost:8080/serving | Can the gateway serve existing accounts and trips? |
| http://localhost:8080/readyz | Can the complete planning path accept traffic? |
| http://localhost:9090/targets | Confirm the web and planner targets are up |
| http://localhost:3000 | Use admin and the generated GRAFANA_PASSWORD from the private .env file. Open Dashboards → Triploom · Service health and AI |

Only the gateway, Grafana and Prometheus are published on loopback. Loki, Tempo, the OpenTelemetry collector and Redis remain internal. The lab uses ephemeral trace, log and Grafana storage. Prometheus keeps a short named-volume history. Protect monitoring access with authentication and TLS before moving off a single-user host.

## 2. Read one trace

    Browser ───► Node.js ───► PostgreSQL
                    │
                    └───────► Python ──► Model for intent and recommendation
                                ├─────► Java for activities and practical notes
                                └─────► Redis and optional Open-Meteo for weather

    Web, planner, catalog ──► OpenTelemetry Collector ──► Tempo
    Gateway API events ─────► OpenTelemetry Collector ──► Loki
    Web and planner metrics ◄── Prometheus
    Grafana queries Prometheus, Loki and Tempo

In browser developer tools find the POST to /api/chat and copy its X-Trace-Id response header. In Grafana Explore select Tempo and look up the ID. In Loki, query {service_name="web"} and filter by the ID. No prompt or session cookie is needed to correlate the request. The Python service records model attempts, backend, input and output token counts when supplied, and whether wording was replaced with a catalog tip. Redis stores only public city forecasts. Local memory and network lookup remain usable if Redis fails.

Check [one recorded trace](evidence/trace.json). Its gateway span took 7.04 seconds. The two model stages took 4.679 and 2.275 seconds. The two Java calls ran concurrently. Adding all spans would double-count nested work. Optimizing Java first would have little effect on that turn.

## 3. Measure and break things

Run from the project root in a disposable local environment. Use real local inference. The tests create disposable accounts and consume rate-limit slots. Do not bypass limits on a shared deployment.

| Command | Question |
|---|---|
| `python3 tests/check.py` | Does the application still enforce ownership, revisions and recovery? |
| `python3 ops/experiments/model-eval.py` | Can it preserve a city, change a budget, switch cities and answer a follow-up using a stop on the route? |
| `k6 run ops/experiments/reads.js` | Can a signed-in customer read the trip list at 10 requests per second for 30 seconds? |
| `python3 ops/experiments/failover.py` | Can a second inference process complete a request when the primary stops? Requires both model containers. |
| `bash ops/experiments/restore.sh` | Can PostgreSQL restore accounts, trips and messages to an isolated database while excluding live sessions? Avoid concurrent writes for this count check. |
| `promtool test rules ops/monitoring/rules.test.yml` | Do the monitoring alerts fire against synthetic outages? |

The failover exercise temporarily stops the local primary and uses a finally block to restart it. Expect slower responses while weights warm up. Both processes share a host and model file, so the demonstration covers loss of one process only. To simulate a total outage, stop both models on your personal lab, verify that /serving still works while /readyz reports 503, and restart them. In Kubernetes the web readiness probe uses /serving so saved trips remain available during an inference outage. The planner checks its own dependencies. The workload uses a bounded concurrency semaphore and rejects excess work with 429.

The recovery exercise creates a private temporary dump inside the database container. It restores into a newly named database and cleans up that database. It does not overwrite the source or test off-site durability. For a production exercise use encrypted external storage, retention controls, checksums, object-level verification and a measured recovery time and recovery point.

## 4. SRE and cost

The proposed API availability objective is 99.9% over 30 days. The local dashboard shows the fraction of responses below 500 over five minutes. This excludes connection failures and counts all 4xx including throttling as served responses. Monitor 429s separately and add an external probe before adopting a customer SLO. TriploomFastBurn fires above 1.44% 5xx for two minutes with at least 100 requests in the five-minute window. The other alerts cover failed scrapes and repeated model errors. Rules run in Prometheus. No paging system or external notifications are configured.

The script below uses rates you supply. For a hypothetical local fleet costing $1 per hour, the example prices tokens at zero to avoid double-counting.

    python3 ops/experiments/cost.py --input 0 --output 0 --hourly 1 --minutes 15

For a hosted model enter the provider's input and output USD rates per million tokens, with a zero fleet cost. Prometheus extrapolates counter increases across the window. Mixed pricing, cached tokens, missing usage, storage, networking and non-inference infrastructure require separate accounting. A turn can generate two calls plus a retry. The result estimates inference cost per 1,000 successful turns, not a full cloud bill.

## 5. Kubernetes

For a laptop with Docker, Kind 0.30+, kubectl and Helm 3.18+, use Bash.

    bash ops/kind.sh
    kubectl --kubeconfig .private/kind.kubeconfig -n triploom port-forward svc/web 18080:8080

Open http://localhost:18080. In another terminal run the following.

    BASE_URL=http://localhost:18080 python3 tests/check.py
    bash ops/experiments/rollout.sh

The script uses an isolated Kind kubeconfig. It builds timestamped images, loads them into one node, creates a runtime Secret from selected .env keys and applies the chart atomically. The database uses a PVC. The local model uses a read-only node mount. The rollout experiment replaces a catalog pod, deliberately stalls an update with an unavailable image, checks both serving replicas and restores the original image. It is scoped to the Kind context. Deleting this cluster also deletes its local data.

The chart sets resource requests, limits, startup, readiness and liveness probes, rolling updates, topology preferences and disruption budgets. NetworkPolicies require an enforcing CNI such as Cilium. They restrict inbound traffic to dependencies, leaving web ingress and outbound policy for the deployment environment. The default Kind network may not enforce them.

EKS values enable HPA. Optional KEDA scaling substitutes a Prometheus-based planner scaler for its CPU HPA. Install KEDA and Prometheus Operator first, configure the monitoring namespace and Secret, set serviceMonitor and keda.enabled to true, and verify selectors, query labels and target throughput. Increasing planner replicas cannot increase a fixed GPU's inference capacity. For GPU mode provision a GPU node pool and NVIDIA plugin first. Pin an approved model revision, check vLLM arguments, allow model download storage and benchmark readiness before routing requests. CPU model hostPath is blocked by the production values guard.

## 6. GitOps and cloud

See [AWS deployment steps](infra/aws/README.md). The application, inference and telemetry components have distinct resource and privacy requirements. Use the local evidence to select a small initial workload. For a job application focus on what you can personally reproduce, then extend the project one change at a time.

Current boundaries include no managed GPU deployment, vector database, Langfuse server, CloudFront distribution, Karpenter, OpenCost, Cilium installation or external pager. The planner retrieves curated notes directly by stop name. OpenTelemetry, Prometheus and explicit token cost inputs cover the initial inference diagnostics. The cloud profile needs an existing or separately installed ingress controller, a real model provider or GPU capacity, a DNS zone and an ACM certificate.
