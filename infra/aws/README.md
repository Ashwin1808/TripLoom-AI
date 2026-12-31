# AWS deployment guide

This module passed local Terraform validation and two tests with a mocked AWS provider. A real account plan, apply, cluster add-ons, database bootstrap, ALB health and DNS have not been exercised. Nothing in the local startup commands invokes AWS. Use a disposable sandbox account with billing alerts. EKS, NAT, EC2, public IPv4, RDS, load balancers, logs, storage, WAF and model calls can incur charges.

## 1. Review the boundary

The default design uses two public and two private subnets in separate availability zones. EKS has private access plus one allowed public operator IPv4 address. The bootstrap identity becomes a cluster administrator. Use an appropriate federated operator role. The two managed CPU workers run in private subnets. EKS control plane logs expire after 14 days. The RDS security group admits PostgreSQL from the cluster security group. RDS manages the admin password in Secrets Manager, retains seven days of backups and requests a final snapshot on destroy. The gateway uses a separate database role.

The single NAT gateway and single-AZ database minimize lab costs. They are availability risks. Plan one NAT per AZ, multi-AZ RDS and resilient model capacity for a production service. Confirm subnet ranges, service quotas, available Kubernetes and add-on versions, region, backup retention and current prices. The three immutable ECR repository names are fixed to triploom-web, triploom-planner and triploom-catalog. Use one installation per account and region.

## 2. Test and plan

From the repository root, run these local checks with Terraform 1.12.

    terraform -chdir=infra/aws init -backend=false -lockfile=readonly
    terraform -chdir=infra/aws fmt -check -recursive
    terraform -chdir=infra/aws validate
    terraform -chdir=infra/aws test

For a real environment, configure encrypted remote state, access controls and locking. Keep all state files and saved plans private. Copy terraform.tfvars.example to terraform.tfvars. Replace the example account and /32 with your own. Check the account with aws sts get-caller-identity. If using the release workflow, configure the GitHub OIDC provider in that account and supply the exact owner/repository. Protect the GitHub release environment with branch restrictions and approvals.

For ingress, pick a supported AWS Load Balancer Controller release. Review the [official controller IAM policy](https://github.com/kubernetes-sigs/aws-load-balancer-controller/tree/main/docs/install) at that release and set alb_policy_file to your reviewed JSON. This creates its Pod Identity role and association. Check that the selected controller supports Pod Identity. Without this file ingress needs an existing controller role. No controller policy is downloaded or attached implicitly.

    terraform -chdir=infra/aws init -reconfigure
    terraform -chdir=infra/aws plan -out=review.tfplan

Review every resource, recurring charge and trust relationship. Only after that review use terraform apply review.tfplan from infra/aws. The root module enables the metrics-server and Pod Identity add-ons. Confirm they are supported in the chosen region and cluster version. Ensure a NetworkPolicy-capable CNI is actually enforcing the chart policies. The Terraform module does not enable CNI network policies automatically.

## 3. Bootstrap the environment

Update the kubeconfig for the provisioned cluster using the chosen AWS region and profile. Confirm the current context and node readiness before any writes. Install a pinned compatible AWS Load Balancer Controller Helm chart in kube-system. Set clusterName, region and vpcId from the Terraform outputs and use service account aws-load-balancer-controller. The ingress uses target type ip. Arrange a regional ACM certificate for the final hostname.

Create the triploom namespace. From a controlled admin session inside the VPC, use a PostgreSQL client with TLS verify-full, the official [AWS RDS trust bundle](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) and the RDS-managed admin credential. Connect as dbowner to database triploom. Provision the application role once using the following psql statements. Inject a separately generated APP_PASSWORD from a secret manager into that session. Do not place it on a command line or in Git.

    \getenv password APP_PASSWORD
    CREATE ROLE triploom LOGIN PASSWORD :'password';
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    CREATE SCHEMA triploom AUTHORIZATION triploom;
    ALTER ROLE triploom SET search_path TO triploom;

Use separate migration ownership and a restricted runtime role before a public release. The lab gateway initializes tables under an advisory lock on startup. Deliver a ConfigMap called rds-ca with key ca.pem containing the trust bundle. Supply Secret triploom-runtime from your secret store with APP_PASSWORD, INTERNAL_TOKEN, METRICS_TOKEN and OPENAI_API_KEY for the hosted profile. Use unique 32-byte random tokens. Enable Redis only with a configured private REDIS_URL and TLS. The optional ServiceMonitor uses a separate triploom-scrape Secret with key token matching METRICS_TOKEN. Avoid copying other runtime credentials into monitoring.

## 4. Publish and reconcile

After the test workflows pass, set GitHub environment variables RELEASE_ROLE and AWS_REGION. The release workflow is manually triggered on main. It builds and scans all three images, uploads CycloneDX SBOMs, uses OIDC to obtain short-lived ECR permissions and signs and verifies each image digest. Review the workflow versions and pin actions to verified commits before enabling public collaboration. An immutable tag can only be pushed once. Promote a revision only when all three signatures verify.

Copy deploy/production.example.yaml to deploy/production.yaml in the GitOps repository. Set the registry output with its trailing slash, signed commit SHA, public HTTPS origin, RDS hostname, regional certificate and WAF ARN. Keep credentials out of this file. The EKS values select hosted inference and disable free weather API calls. Configure spending caps on the model provider. Preview the deployment with the actual context and secrets already in place.

    helm template triploom deploy/triploom -n triploom -f deploy/eks.yaml -f deploy/production.yaml | kubectl apply --dry-run=server -n triploom -f -

Install Argo CD separately. Restrict its AppProject to the trusted repository and namespace, then adjust the repository URL and project in deploy/gitops/application.yaml. Review the rendered resources before enabling synchronization. Self-healing is enabled and pruning is disabled. Verify ALB targets, RDS TLS and the /serving endpoint before switching public traffic. The optional Terraform dns input creates a Route 53 alias after the ALB exists. The chart does not manage DNS. The WAF implements a regional rate rule. Tune it and configure trusted proxy IP handling before sending real users through the gateway.

Rollback by reverting the signed image tag in Git and monitoring the deployment. The lab rollout test is deliberately scoped to the separate local Kind cluster. Backward-compatible schema migrations are required for application rollbacks. Kyverno's optional signature policy starts in Audit mode. Replace OWNER and REPO, verify ECR pull permissions, check admission reports and test rejection on a sandbox before enforcing it. The policy covers the three named images, not every possible image or registry.

## 5. Teardown

Disable Argo reconciliation. Remove the DNS alias if managed here. Delete the application ingress first and confirm the ALB and related interfaces disappear before removing the controller or EKS. Preserve data and audit logs under your retention plan. ECR repositories with images block deletion. Review image retention before removing any releases. Review a destroy plan with terraform plan -destroy. Check remaining RDS snapshots, volumes, log groups, elastic IPs, NAT gateways, secret retention and the billing console after teardown. Reused names may conflict with retained snapshots.
