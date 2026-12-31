#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
k() { kubectl --kubeconfig .private/kind.kubeconfig --context kind-triploom -n triploom "$@"; }
before=$(k get pods -l app=catalog -o jsonpath='{.items[0].metadata.name}')
k delete pod "$before" --wait=true
k rollout status deployment/catalog --timeout=120s
k wait --for=condition=Ready pods -l app=catalog --timeout=120s
test "$(k get deployment catalog -o jsonpath='{.status.readyReplicas}')" = 2
test "$(k get pods -l app=catalog --field-selector=metadata.name="$before" -o name)" = ""
original=$(k get deployment catalog -o jsonpath='{.spec.template.spec.containers[0].image}')
restore() {
  k set image deployment/catalog catalog="$original"
  k rollout status deployment/catalog --timeout=120s
}
trap restore EXIT
# Keep both healthy replicas. The canary cannot pass its startup probe.
k set image deployment/catalog catalog=example.invalid/triploom:missing
if k rollout status deployment/catalog --timeout=20s; then
  echo 'Expected the rollout to stall' >&2
  exit 1
fi
test "$(k get deployment catalog -o jsonpath='{.status.availableReplicas}')" = 2
k get pods -l app=catalog
