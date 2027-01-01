#!/usr/bin/env bash
# Builds an isolated local cluster. Does not change the current kubectl context.
set -euo pipefail
cd "$(dirname "$0")/.."
cluster=triploom
context=kind-$cluster
export KUBECONFIG="$PWD/.private/kind.kubeconfig"
mkdir -p .private
python3 setup.py
test -s models/qwen.gguf
if ! kind get clusters | grep -qx "$cluster"; then
  kind create cluster --name "$cluster" --kubeconfig "$KUBECONFIG" --wait 150s --config=- <<YAML
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
    extraMounts:
      - hostPath: "$PWD/models/qwen.gguf"
        containerPath: /triploom/qwen.gguf
        readOnly: true
YAML
else
  kind export kubeconfig --name "$cluster" --kubeconfig "$KUBECONFIG"
fi
k() { kubectl --context "$context" "$@"; }
if k -n argocd get application.argoproj.io/triploom >/dev/null 2>&1; then
  echo 'Argo CD owns this lab. Detach its Application before a direct Helm upgrade.' >&2
  exit 1
fi
extra=()
if [[ "${LOCAL_INFERENCE_BUILD:-0}" == 1 ]]; then
  sh lab build inference
  docker tag triploom-agent-inference:latest triploom-inference:lab
  kind load docker-image --name "$cluster" triploom-inference:lab
  extra+=(--set-string inference.image=triploom-inference:lab)
fi
tag="lab-$(date +%s)"
for service in web planner catalog; do
  image="triploom-$service:$tag"
  docker build -t "$image" "$service"
  kind load docker-image --name "$cluster" "$image"
done
k create namespace triploom --dry-run=client -o yaml | k apply -f -
grep -E '^(INTERNAL_TOKEN|METRICS_TOKEN|APP_PASSWORD|POSTGRES_PASSWORD)=' .env |
  k -n triploom create secret generic triploom-runtime --from-env-file=/dev/stdin --dry-run=client -o yaml |
  k -n triploom apply --server-side -f -
helm upgrade --install triploom deploy/triploom --kube-context "$context" --namespace triploom \
  --set-string "tag=$tag" --set-string origin=http://localhost:18080 "${extra[@]}" --atomic --timeout 10m
k -n triploom get pods,svc
echo 'Next run kubectl --kubeconfig .private/kind.kubeconfig -n triploom port-forward svc/web 18080:8080'
