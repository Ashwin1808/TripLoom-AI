# One month with Triploom

Use the [platform exercises](PLATFORM.md) and [local results](evidence/README.md) as references. Start applying in week one. A month gives you time to collect evidence of what you can operate. Keep your claims tied to what you have personally done and can reproduce.

## Day 1 · Trace one request

Start the Compose stack using the README and create an account. Keep the recovery code private. Type **Rome 2 days food $40**. Open the browser developer tools, choose Network, select the chat request and inspect its response.

1. Find the city and budget in the JSON. Change the budget to $0 and predict the result before you send it.
2. Open web/server.mjs and locate the outgoing fetch to /plan. Find the matching FastAPI route in planner/app.py. Follow run to the catalog URL. From the planner container, read the same data with `docker compose exec planner python -c "import httpx; print(httpx.get('http://catalog:8082/cities/rome').json())"`.
3. Change the price of a listed activity in catalog/rome.json. Read the endpoint again. Why is the old value still there? Run `docker compose up -d --build catalog` and check again. The image contains a copy of the JSON files. Java reads them at startup. Restore the price and rebuild after the experiment.
4. Draw the request path from memory. Which port would a customer need access to?

## Day 2 · Learn what a health check proves

With all services running, compare these two responses.

    curl -i http://localhost:8080/healthz
    curl -i http://localhost:8080/readyz

Stop Java with `docker compose stop catalog`. Predict both status codes and try again. Send another chat request and inspect `docker compose logs --tail=10 web planner`. Run `docker compose start catalog` and repeat once Java is ready. Try the same exercise with the inference container. Open a saved trip while inference is down. Which operations still work?

The gateway still serves static files and returns 200 for liveness. Readiness and chat return 503 while the catalog is down. Restarting the gateway cannot restore Java. A readiness check tied to shared dependencies can remove every replica during one outage. Decide whether a production site should keep serving its landing page while trip planning is degraded.

## Days 3–30

| Days | What to build yourself | Evidence to keep |
|---|---|---|
| 3–5 | Recreate the web Dockerfile in a practice branch. Explain the working directory, copied files, user and command. Run Compose. Explain why localhost cannot reach a different container. | Container logs and a diagram of service DNS |
| 6–7 | Run the checks and sequential AI test. Build a separate k6 test for authenticated reads. Increase read concurrency gradually. | Table with workers, throughput, errors, p95 and hardware |
| 8–11 | Use kind or Docker Desktop Kubernetes. Write a Deployment and ClusterIP Service for Java. Add planner and web using ConfigMaps for URLs and Secrets for credentials. Connect PostgreSQL and inference using private services. Set probes and resource requests. | A working web port-forward and one failed rollout you reversed |
| 12–14 | Delete a pod, scale a Deployment, then add metrics-server and HPA. Package repeated values with Helm. | Before and after pod counts, readiness timeline and rollout history |
| 15–18 | Run the included GitHub Actions workflow on your own repository. Add image scanning, an SBOM and immutable image tags. Let Argo CD sync a local cluster from Git. | One failed check and a successful rollback by Git revert |
| 19–21 | Scrape /metrics with Prometheus using a private bearer credential. Explain why the scrape token and service token are separate. Graph request rate and server errors in Grafana. Add duration histograms, OpenTelemetry traces and centralized logs. | One trace crossing all three services and one tested alert |
| 22–26 | Set an AWS budget alert before creating resources. Write Terraform for VPC, ECR, IAM and a short-lived EKS cluster. Use GitHub OIDC, private internal services and an ALB with TLS for the gateway. | Reviewed plan, deployment proof and verified teardown |
| 27–30 | Run a staged k6 workload against an authorized test environment. Document bottlenecks, cost, and what happens when a replica disappears. Record a 90-second demo and practice the interview questions below. | Benchmark report, demo, architecture diagram and résumé bullet |

Budget alerts do not cap spending. Check EKS control plane, NAT gateway, load balancer, IPv4, storage and log costs. Delete Kubernetes load balancers before destroying the cluster. Check for remaining billable resources. No AWS resources are needed for the local exercises.

## What would one million users mean?

Choose a workload before sizing infrastructure. Suppose one million daily active users each send five requests a day. That averages about 58 requests per second. A tenfold peak would be about 579 requests per second. One million concurrent users is a different experiment.

Benchmark authenticated reads and model generation separately. For example, if 90% of peak traffic reads saved trips, the remaining 10% could mean about 58 generations per second. Each turn calls the model twice. At 10 seconds per turn, Little’s law suggests roughly 580 concurrent turns at steady state. The local planner permits two. The default global quota is 500 attempts per 24 hours across all users. It protects a development setup and would reject a public workload at this scale.

Record throughput, wait time, generated tokens per second, refusal rate, queue length and cost per successful trip. Increase traffic only on an isolated test deployment with a fixed spending ceiling. Model latency can grow sharply with concurrency. To handle a real peak, evaluate GPU batching, asynchronous jobs, admission control, per-tenant budgets and a measured fallback policy. For reads, monitor database pool saturation, query latency and index use. Agree on separate service objectives for reading trips and generating them.

## Applying for jobs

Target junior DevOps, cloud support, platform engineering and associate SRE openings. Each weekday, tailor three applications and practice one technical explanation. Link a repository and demo once you have reviewed and published them. Never include credentials.

After running and understanding the local stack, adapt this project entry to match your contribution.

**Triploom | Personal project · Java, Python, Node.js, Docker Compose**

- Operated a three-service travel planner locally and validated budget constraints across 288 test combinations.
- Tested service readiness by stopping the catalog, observing HTTP 503 responses and verifying recovery. Measured end-to-end model latency with a repeatable workload.

Be ready to explain which code was AI-assisted, which changes you made, and what you verified. Add cloud and Kubernetes claims only after running those deployments.

### Interview practice

- Why can two different planner replicas handle successive messages from the same traveler?
- Which component enforces the budget, and what prevents an expensive stop from getting through?
- Why might the homepage work when chat fails?
- How would you find the first bottleneck at 600 requests per second?
- Why does a successful five-trip smoke test tell you little about daily active users?

### Local reference run

A local CPU run with Qwen2.5 1.5B took a median 8.84 seconds over five sequential requests. The slowest took 10.29 seconds. This was a development measurement before the final stop notes were added to the prompt. It is too small to establish p95, capacity or a service guarantee. The original rules-only version measured a different workload. Rerun tests/load.py and record your own results.

A separate integration run stopped inference and observed 200 for gateway liveness and 503 for readiness. Registration, recovery, account isolation, trip revision conflicts and deletion were tested with disposable accounts. Reproduce each result before describing it as your own work.
