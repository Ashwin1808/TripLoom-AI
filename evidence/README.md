# Triploom · Local engineering report

The workload was a three-service AI travel planner on a shared Linux machine with a four-core CPU quota, 16 GiB of memory and rootless Docker. Local inference used Qwen2.5 1.5B. For disk efficiency the monitoring tools used their release binaries mounted in lightweight containers. The published Compose overlay specifies upstream monitoring images. The environment also supplied a private CA during image builds. The source archive contains no CA override, model weights, test password or service credential.

## Read performance

The k6 scenario requested the authenticated **empty trip list** from one disposable account at 10 scheduled reads per second for 30 seconds. Signup and deletion were separate requests. A dropped iteration means k6 could not start the scheduled request.

| Run | Reads completed | Dropped | p95 | HTTP failures |
|---|---:|---:|---:|---:|
| [During standby startup](k6-during-startup.txt) | 270 | 32 | 767.99 ms | 0 |
| [After startup](k6-after-startup.txt) | 296 | 5 | 92.05 ms | 0 |
| [Final run](k6-final.txt) | 300 | 0 | 32.96 ms | 0 |

The first two runs started with three virtual users and allowed up to eight. The final run preallocated twelve to avoid waiting for worker creation. The pass criteria stayed fixed at p95 below 500 ms, fewer than 1% HTTP failures, more than 99% successful checks and zero dropped iterations. Host contention varied between runs. No causal speedup is claimed. This test does not measure concurrent AI generation, sustained capacity or a million users.

## Functional and reliability checks

| Exercise | Observed result |
|---|---|
| [Authenticated API](api.txt) | Passed account recovery, privacy, revocation, chat, revision conflict and deletion checks. An initial run timed out under concurrent container activity. |
| Route search | 288 combinations of city, days, interest and budget passed, including a separate city-preservation check. |
| [Live model evaluation](model-eval.txt) | Four turns passed the destination, day, budget and selected-stop checks. Factual quality still requires human evaluation. |
| [Distributed trace](trace.json) | One successful AI request took 7.04 seconds across all three services. This is a single observation. |
| [Model failover](failover.txt) | The first cold run exceeded the guide call timeout. A repeat returned a complete itinerary via standby in 6.69 seconds. The primary returned to healthy. |
| PostgreSQL recovery | Restored three disposable accounts, one trip and one conversation row into a fresh database, checked counts and confirmed zero restored sessions. |
| [Observability](grafana.png) | Verified both scrape targets, an 11-panel dashboard, Loki events and a trace in Tempo. [Prometheus rule tests](alerts.txt) passed for scrape loss and fast budget burn. |
| [Kubernetes](kubernetes.txt) | Helm lint passed. A Kubernetes 1.33 API server with etcd accepted 53 dry-run resource submissions across local, EKS hosted-model and GPU variants. No nodes or workloads ran in that control plane. |
| [AWS](terraform.txt) | Terraform 1.12.2 validated the module and passed two mocked-provider tests. No real account plan or deployment ran. |
| Delivery | actionlint passed. The GitHub-hosted tests, image scans, publication, signature checks, Argo CD synchronization and admission enforcement still need a connected repository and environment. |

## Interview demo

1. Draw the request path and explain why the model can rank activities while Python enforces the price cap.
2. Compare a trip-list read with a chat request. Use the trace to explain where the seven seconds went.
3. Show the two failed performance gates. Explain why a client can miss scheduled traffic while the API reports no errors.
4. Explain how keeping gateway readiness separate from inference readiness protects account access.
5. Describe the difference between an API dry run, a live pod rollout and an AWS deployment. Demonstrate whichever you have run yourself.

### Résumé wording after you reproduce the tests

**Triploom | Personal DevOps and SRE project**

- Instrumented a three-service AI travel planner with OpenTelemetry, Prometheus, Grafana, Loki and Tempo. Traced a customer request through Node.js, Python and Java.
- Tested model failover and PostgreSQL recovery. Measured authenticated trip-list reads with k6 and documented missed load targets during startup.

Use your own measurements when applying. Supply the repository and test evidence, and describe how you used AI in the build.
