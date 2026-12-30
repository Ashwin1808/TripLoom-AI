# One month with Triploom

Start applying in week one. A month gives you time to collect evidence of what you can operate. Keep your claims tied to what you have personally done and can reproduce.

## Day 1 · Trace one request

Start the three native processes using the README. Open the site. Type **Rome 2 days food $40**. Open the browser developer tools, choose Network, select the chat request and inspect its response.

1. Find the city and budget in the JSON. Change the budget to $0 and predict the result before you send it.
2. Open web/server.mjs and locate the outgoing fetch to /plan. Find the matching do_POST in planner/app.py. Follow plan to the catalog URL. Open http://127.0.0.1:8082/cities/rome directly.
3. Change the price of a listed activity in catalog/rome.json. Refresh the catalog endpoint. Why is the old value still there? Restart Java and check again. Java reads its files once at startup. Restore the price after the experiment.
4. Draw the request path from memory. Which port would a customer need access to?

## Day 2 · Learn what a health check proves

With all services running, compare these two responses.

    curl -i http://localhost:8080/healthz
    curl -i http://localhost:8080/readyz

Stop only Java with Ctrl+C. Predict both status codes and try again. Send another chat request and inspect the Node terminal. Restart Java and repeat.

The gateway still serves static files and returns 200 for liveness. Readiness and chat return 503 while the catalog is down. Restarting the gateway cannot restore Java. A readiness check tied to shared dependencies can remove every replica during one outage. Decide whether a production site should keep serving its landing page while trip planning is degraded.

## Days 3–30

| Days | What to build yourself | Evidence to keep |
|---|---|---|
| 3–5 | Recreate the web Dockerfile in a practice branch. Explain the working directory, copied files, user and command. Run Compose. Explain why localhost cannot reach a different container. | Container logs and a diagram of service DNS |
| 6–7 | Run the checks and load test. Change concurrency and repeat three times per setting. | Table with workers, throughput, errors, p95 and hardware |
| 8–11 | Use kind or Docker Desktop Kubernetes. Write a Deployment and ClusterIP Service for Java. Add planner and web using ConfigMaps for URLs. Set probes and resource requests. | A working web port-forward and one failed rollout you reversed |
| 12–14 | Delete a pod, scale a Deployment, then add metrics-server and HPA. Package repeated values with Helm. | Before and after pod counts, readiness timeline and rollout history |
| 15–18 | Run the included GitHub Actions workflow on your own repository. Add image scanning, an SBOM and immutable image tags. Let Argo CD sync a local cluster from Git. | One failed check and a successful rollback by Git revert |
| 19–21 | Scrape /metrics with Prometheus. Graph request rate and server errors in Grafana. Add duration histograms, OpenTelemetry traces and centralized logs. | One trace crossing all three services and one tested alert |
| 22–26 | Set an AWS budget alert before creating resources. Write Terraform for VPC, ECR, IAM and a short-lived EKS cluster. Use GitHub OIDC, private internal services and an ALB with TLS for the gateway. | Reviewed plan, deployment proof and verified teardown |
| 27–30 | Run a staged k6 workload against an authorized test environment. Document bottlenecks, cost, and what happens when a replica disappears. Record a 90-second demo and practice the interview questions below. | Benchmark report, demo, architecture diagram and résumé bullet |

Budget alerts do not cap spending. Check EKS control plane, NAT gateway, load balancer, IPv4, storage and log costs. Delete Kubernetes load balancers before destroying the cluster. Check for remaining billable resources. No AWS resources are needed for the local exercises.

## What would one million users mean?

Choose a workload before sizing infrastructure. Suppose one million daily active users each send five requests a day. That averages about 58 requests per second. A tenfold peak would be about 579 requests per second. One million concurrent users is a different experiment.

For the first measured target, design a 30-minute run at 600 requests per second with p95 below 500 ms and fewer than 1% server errors. These are proposed targets. Use a separate load generator, monitor saturation and verify the generator keeps pace. Step up gradually and stop on sustained errors. Repeat with one replica unavailable. Compare resource consumption by tier before changing replica counts.

Before public traffic, replace the Python development HTTP server with a production server with bounded concurrency. Add rate limits, TLS, private metrics, service authentication, and input validation for broader language. Serve photos through CloudFront and S3. Add durable storage with user ownership checks only when introducing cross-device saved trips. Keep any future model calls behind quotas, timeouts and cost limits. Measure token costs separately.

## Applying for jobs

Target junior DevOps, cloud support, platform engineering and associate SRE openings. Each weekday, tailor three applications and practice one technical explanation. Link a repository and demo once you have reviewed and published them. Never include credentials.

After running and understanding the local stack, adapt this project entry to match your contribution.

**Triploom | Personal project · Java, Python, Node.js, Docker Compose**

- Operated a three-service travel planner locally and validated budget constraints across 27 test combinations.
- Tested service readiness by stopping the catalog, observing HTTP 503 responses and verifying recovery. Measured throughput and p95 latency with a repeatable workload.

Be ready to explain which code was AI-assisted, which changes you made, and what you verified. Add cloud and Kubernetes claims only after running those deployments.

### Interview practice

- Why can two different planner replicas handle successive messages from the same traveler?
- Which component enforces the budget, and what prevents an expensive stop from getting through?
- Why might the homepage work when chat fails?
- How would you find the first bottleneck at 600 requests per second?
- Why does a successful 300-request test tell you little about daily active users?

### Local reference run

One Docker Compose run on a shared Linux workspace completed 300 requests with five workers at 194.6 requests per second and 39.0 ms p95. All checked responses stayed within budget. Re-run on your own hardware and report your measurements. This sample is too short to establish sustained capacity.

Two startup failures worth tracing in Git are file permissions for non-root processes and an HTTP proxy intercepting the internal catalog request. The Dockerfiles set readable file modes and preserve directory traversal. Compose excludes the internal catalog hostname from the planner's proxy settings.
