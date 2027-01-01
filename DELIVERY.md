# Release and rollback runbook

## The working local pipeline

Use the exact checkout you pushed. The two automatic workflows run on pushes and pull requests. The integration job creates a disposable Compose deployment with a real local model. It checks the route solver, identities, ownership, OTP, ticket settlements, the agent queue and mocked external APIs. It scans the tested web, planner and catalog images with Trivy. An independent job only starts PostgreSQL and the gateway so an inference failure cannot hide an inventory bug. That job races accounts, checks degraded film search and restores a scratch database.

Platform checks run Terraform format, locked provider initialization, validation and mock tests, Helm lint, an offline Git promotion and rollback, and a Trivy filesystem scan. The cluster job creates a Kind node, loads local images, mounts the model, installs the chart and deletes a Java pod. It attempts an invalid rollout, checks the two previous replicas remain available, restores the image and tests a customer request.

On a public push to this branch only, the cluster job also installs Argo CD Core, pins the exact public Git revision to the local image tags, and deliberately reduces the catalog replica count. Success means Argo restores the declared count of two. It then installs kube-prometheus-stack, enables chart monitoring through the Argo Application, checks Prometheus has sampled the gateway and loaded the CPU rule, and waits for the Grafana deployment. The job uses an ephemeral runner. It does not publish a persistent cluster.

## Run the same path on a Mac

Install Docker Desktop, Git, Python 3.10+, kubectl, Kind, Helm 3 and optionally k6. The CI lab uses Kind 0.30.0 and Helm 3.18.6. Start from a clean clone of the public branch. The scripts use a dedicated kubeconfig at .private/kind.kubeconfig. Do not commit it. Kind needs disk for a second set of images and memory for its control plane. Stop the Compose stack first if needed.

```bash
sh lab stop
LOCAL_INFERENCE_BUILD=1 bash ops/kind.sh
export KUBECONFIG="$PWD/.private/kind.kubeconfig"
kubectl config current-context
kubectl -n triploom get pods,svc,pdb
bash ops/experiments/rollout.sh
bash ops/argo-kind.sh
kubectl -n argocd get applications.argoproj.io
bash ops/monitor-kind.sh
kubectl -n triploom get servicemonitor,prometheusrule
kubectl -n triploom port-forward svc/web 18080:8080
```

The expected context is **kind-triploom**. Browse http://localhost:18080. The local model build avoids a GHCR pull for llama.cpp. Other registries must still be reachable. This deployment has its own database and users. In another terminal, start in the same checkout and run the following.

```bash
export KUBECONFIG="$PWD/.private/kind.kubeconfig"
BASE_URL=http://127.0.0.1:18080 FEED=cinema k6 run ops/experiments/flash.js
kubectl -n monitoring port-forward svc/monitoring-grafana 13093:80
```

Open http://localhost:13093. On your own Mac, copy the generated password directly to the clipboard with the following command. Use admin and clear your clipboard afterwards.

    kubectl --kubeconfig .private/kind.kubeconfig -n monitoring get secret monitoring-grafana -o jsonpath='{.data.admin-password}' | base64 -D | pbcopy

Find **Triploom Film Club**. The panels show cinema p95, reads per second, holds, film guide selections, queue depth, completion p95, CPU and restarts. Idle series can be empty. Generate traffic and wait for two scrapes. If panels stay blank, check that the ServiceMonitor and PrometheusRule carry the release label monitoring, and confirm the target has a valid bearer secret. Open Prometheus with `kubectl --kubeconfig .private/kind.kubeconfig -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 19090:9090`. Query `max(triploom_agent_pending{namespace="triploom"})`. See [monitoring.yaml](deploy/triploom/templates/monitoring.yaml) for exact thresholds. Alertmanager delivery to an external receiver requires separate configuration.

Run the failed rollout exercise **before** Argo adoption. Once adopted, Argo corrects direct changes. Do not use two writers for the same desired state. To intentionally hand the disposable lab back to Helm, delete only the local Application without a resources finalizer. Check the context and finalizers first. Rebuild the Kind lab after changing local images. The bootstrap Application pins a commit because unbuilt commits have no matching local image.

## Practice the two-repository workflow offline

    bash ops/gitops-check.sh
    bash ops/export-gitops.sh ../triploom-desired
    git -C ../triploom-desired log --oneline
    git -C ../triploom-desired remote -v

The export creates a new local Git repository. It has no remote. The test creates a temporary separate repository, renders two releases with fixture digests, verifies all three image changes, reverts the second release and compares the exact rendered YAML. A wrong registry and an incomplete release must be refused. Fixture digests never identify published images. A separate public repository is not needed for this exercise.

## Cloud release prerequisites

Read [the AWS guide](infra/aws/README.md) and complete a cost review first. The deployment target is optional. The current source branch cannot publish production images. Enabling the release requires a reviewed merge to protected main, configured environments and a deliberate manual workflow dispatch. Keep the deployed chart and production.yaml in an independently protected manifest repository. Configure the future repository once from the export. Set its branch protection to require review. Replace the placeholder origin, RDS host, certificate and WAF ARN. Grant Argo read access to that repository only.

| Environment | Variables and secrets | What breaks if missing |
|---|---|---|
| quality | Variable SONAR_HOST_URL with an HTTPS SonarQube server reachable by the runner. Secret SONAR_TOKEN scoped to project triploom. Configure a meaningful quality gate. | Java compilation and source analysis must pass the server-side quality gate before publication. |
| release | Variables RELEASE_ROLE and AWS_REGION. Use repository and branch restrictions plus required reviewers. Create the GitHub OIDC provider and the Terraform delivery role for the release environment. | No permission to push to the three private ECR repositories. Never put an AWS access key in Git. |
| promotion | Variables ECR_REGISTRY without a trailing slash, GITOPS_REPO as the separate repository name in the same owner account and GITOPS_APP_ID. Secret GITOPS_APP_PRIVATE_KEY. Install the App only on the desired state repository with contents and pull request write permissions. | No GitOps PR. The signed images can remain in ECR without affecting running workloads. |

The workflow waits for integration, platform validation and SonarQube. Each image is rebuilt, produces a CycloneDX SBOM, and must pass Trivy before being pushed. The vulnerability threshold is high or critical with a fix available. Track unpatched exceptions separately. The workflow uses OIDC, unique immutable tags and keyless Cosign signatures. It checks the workflow identity and issuer. Publishing individual images can partially succeed. The promotion job requires verified artifacts for **all three** images in the expected registry.

The promotion job opens one PR changing deploy/release.json. It never updates the cluster. Review the three digests, vulnerability reports, schema compatibility and rendered Helm diff. For first installation, create the namespace and required secrets, complete database bootstrap and add-ons, and set both source URLs in [the Argo configuration](deploy/gitops/application.yaml). Install the project and Application after the first release merge. Later merges update main in the manifest repository, and Argo automatically reconciles it. Drift correction is on, automated deletion is off, and HPA controls replicas. Use a NetworkPolicy-enforcing CNI. The optional Kyverno policy starts in Audit mode. Validate rejection of an unsigned test artifact in a disposable environment before enabling enforcement.

## Rollback decision

A failed readiness check keeps new endpoints out of rotation. A readiness failure cannot detect a pricing bug. Watch error rates, booking conflicts, payment review counts and tail latency after each release. If a release damages a customer journey, stop further promotions. Revert the manifest promotion in a new reviewed PR. Inspect the previous digest, wait for Argo sync and health, exercise one test hold, and record recovery time. A Git revert does not roll back the database. Use compatible expand-and-contract migrations and restore rehearsal before changes to persistent data.

The EKS profile has no demo shows or payment simulation. A public launch needs an authorized inventory provider, an ingestion process, approved merchant onboarding, verified payment webhooks, refund and settlement reconciliation, supported tax and privacy processes, provider contracts, security testing, multi-AZ database and model capacity, backup objectives and a staffed escalation path.
