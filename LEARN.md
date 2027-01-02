# Triploom · AI and DevOps in 30 days

Aim to explain a request, change one behavior, measure the effect and recover from a failure. Put your own measurements in your portfolio. An interviewer can ask how you know that a change helped.

## Day 1 · Trace one request

Start the V6 office profile using [the setup guide](README.md). In the same directory run these commands.

```bash
git branch --show-current
git rev-parse --short HEAD
python3 office.py --check
sh lab ps
curl -fsS http://localhost:8094/serving
curl -fsS http://localhost:8094/readyz
```

Expect seven services. Only the gateway has a host port. A process can be alive while its database or model has failed. `/healthz` checks the process. `/serving` checks PostgreSQL. `/readyz` adds the catalog and inference, plus the cinema startup flags and Redis status. Vector initialization and encoder loading are startup signals. A successful retrieval gives stronger evidence of current availability.

Open a movie in Chennai. Click **Ask about this film**, then **Two adjacent seats**. Choose a proposed pair, press **Hold**, then release it. No checkout is needed. Inspect the requests and responses in the browser Network panel. Keep cookies, OTPs, addresses and response bodies with personal information out of screenshots.

| Hop | Read this code | Explain the decision |
| --- | --- | --- |
| Browser | `web/movie.mjs` and `web/listings.mjs` | Which action changes the database? Which action only displays a suggestion? |
| Node.js | `web/live.mjs` | How does the session key isolate two accounts asking about the same title? |
| FastAPI | `planner/concierge.py` | What does `plan` ask Qwen to return? What happens if the tool prediction conflicts with “two seats”? |
| Data | `planner/library.py` | Why can a movie rank highly and still have no eligible show? |
| Transaction | `web/studio.mjs` | What happens if two users try C3–C4 and C4–C5 at the same time? |
| Payment | `web/razorpay.mjs` and `web/ticket-delivery.mjs` | What protects against a duplicate callback and why must the email worker wait for confirmation? |

Write a short answer for each row. Then close the browser and explain the flow out loud without opening the code. Describe what still works if the planner is offline.

## Day 2 · Understand and evaluate the agent

**Tokens** are pieces of text the language model processes. Qwen chooses from a small set of actions. That structured choice can still be wrong. The graph applies constraints, fetches data and selects evidence. Its output cannot sign a payment or write a seat hold.

**Embeddings** represent meaning as numbers. MiniLM turns each film passage and the question into 384 numbers. The cosine distance operator `<=>` in pgvector finds the closest passages within a candidate set. Movies with changed passages are re-embedded. The user question is encoded for this request only. Similarity is useful for mood and themes. Remaining seats, price, date and time need exact checks.

**Retrieval-augmented generation** gives the model evidence at request time. The recommendation step selects from retrieved evidence lines. Direct fact lookups can return structured facts without a second generation. **Memory** saves filters, last movie and show key in Redis for follow-ups. This does not retrain Qwen.

Run the integration exercise twice. It uses the planner image, a disposable schema in the index database and namespaced short-lived cache entries. It intercepts all movie, location and tracing providers. The second command invokes your local model. Run it while the app is idle.

```bash
sh lab exec -T planner python - < tests/agent6.py
sh lab exec -T -e REAL_QWEN=1 planner python - < tests/agent6.py
```

The first run checks the plumbing with a deliberately simple model fixture. Only the second measures Qwen. Compare the raw predictions to the final tool choices. A high routing score cannot tell you whether an answer was useful or a source was current.

**Your change.** Add two cases to a copy of the test. Request a Tamil thriller below ₹250 and then one within ₹250. The fixture has an eligible show at exactly ₹250. Predict both results before you run it. Trace the one-paise difference in `filters`. Add an assertion for zero matching shows and one for the ₹250 show. Commit that test in your own branch. Next add a question such as “Can we sit side by side?” and check the number of proposed seats. Fix the intent handler if it misses that phrasing.

## Day 3 · Read operational evidence

After using the assistant in your browser, inspect aggregates. These commands avoid printing credentials, conversation content and customer records.

```bash
sh lab exec -T library psql -U cinema -d cinema -c 'SELECT count(*) AS indexed_films FROM passages'
sh lab exec -T library psql -U cinema -d cinema -c 'SELECT count(*) AS imported_titles FROM titles'
sh lab exec -T cache redis-cli INFO stats | grep -E 'keyspace_hits|keyspace_misses|evicted_keys'
sh lab exec -T planner python - <<'PY'
import os, urllib.request
request = urllib.request.Request('http://127.0.0.1:8081/metrics',
    headers={'Authorization': 'Bearer ' + os.environ['METRICS_TOKEN']})
with urllib.request.urlopen(request, timeout=5) as response:
    for line in response.read().decode().splitlines():
        if line.startswith(('triploom_movie_turns_total', 'triploom_movie_route_total',
                            'triploom_movie_source_total', 'triploom_movie_turn_seconds_count')):
            print(line)
PY
```

An empty `titles` table is expected until you import IMDb. `passages` fills as you use the assistant. Redis hits cover more than movie search. For two repeated questions, record the change in hits, model calls, latency and chosen tools. An integration exercise runs in its own Python process, so its counters do not appear in the running API.

## Day 4 · Run a failure drill

In your local lab, after completing or releasing any holds, stop only the cache. This drops temporary conversation state. Your saved orders and reviews remain in PostgreSQL.

```bash
sh lab stop cache
curl -fsS http://localhost:8094/serving
curl -fsS http://localhost:8094/readyz
sh lab start cache
python3 office.py --check
```

With the cache stopped, expect `redis` to be false and the database probe to stay healthy. Ask a self-contained question while the cache is down. Check that a new turn works and that memory is marked offline. Restoring Redis does not recover lost conversation keys. Document detection, impact, recovery and what you would alert on.

## Days 5–30 · Build your operating skills

| Days | Build or practise | Evidence to keep |
| --- | --- | --- |
| 5–7 | Read each Dockerfile, map private networks, trace service DNS, inspect CPU and memory with `docker stats --no-stream`. Repeat the seat race against a disposable database. | A dependency diagram and the two competing HTTP outcomes |
| 8–10 | Run the settings, gateway and agent tests. Add a CI job with clean disposable services, build images and record immutable digests. | A failing test you fixed and the successful rerun |
| 11–13 | Scan code, dependencies, Git history and container images. Add Trivy and a SonarQube quality gate. Generate an SBOM. Keep test keys and model weights out of CI builds. | One finding, its severity, fix and rescan |
| 14–16 | Practise deployments, Services, resource requests, probes, storage and secrets on local Kubernetes. Keep the office profile on localhost. Use a disposable workload for cluster practice, then design staging-safe configuration separately. | A rollout, forced pod replacement and rollback with timestamps |
| 17–19 | Package that workload using Helm. Separate application commits from desired state, then let Argo CD reconcile a local cluster. Revert the Git change to roll back. | A Git diff and controller sync history |
| 20–22 | Connect Prometheus and Grafana. Start with read latency, error ratio, memory, model latency, raw tool disagreements and retrieval fallback. Add an alert with a runbook. | A dashboard and a measured failure drill |
| 23–25 | Run `k6 run tests/local-visits.js` on localhost. Separately measure AI latency on a fixed benchmark and booking contention with isolated fixtures. Compare model sizes if your machine allows. | Test definitions, hardware, total requests, errors, p50, p95 and route accuracy |
| 26–27 | Back up a disposable database and restore to a separate database. Verify row counts, owner isolation and ticket history. | Measured recovery time and the age of the newest restored data |
| 28–29 | Design an AWS VPC, private subnets, EKS, RDS, cache, IAM and secrets with Terraform. Validate the design and estimate cost before provisioning. Keep customer data out. | A diagram, security boundaries and a monthly cost estimate |
| 30 | Give a five-minute demo. Explain the request, AI mistakes, hard constraints, paid state, monitoring, failure and rollback. | A README with your own measurements and a short demo |

These are learning assignments. The V6 branch contains the application, local stack and tests. The Kubernetes, pipeline and AWS exercises are future work for this version. Keep this build private to localhost. Public sales require the provider and operational work in the README.

## Interview checkpoint

Be ready to explain why an HTTP 200 does not prove AI quality, how your test isolates one model change, why a unique starting seat alone cannot protect overlapping ranges, and how you prevent retrying a payment from creating another order. When you can reproduce these results and defend a change you made, you have useful evidence for DevOps, platform and AI infrastructure interviews.
