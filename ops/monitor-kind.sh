#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export KUBECONFIG="$PWD/.private/kind.kubeconfig"
k(){ kubectl --context kind-triploom "$@"; }
k -n argocd get application.argoproj.io/triploom
chart=.private/kube-prometheus-stack-97.3.1.tgz
curl -fsSL --retry 3 -o "$chart" "https://github.com/prometheus-community/helm-charts/releases/download/kube-prometheus-stack-97.3.1/${chart##*/}"
python3 - "$chart" <<'PY'
import hashlib,pathlib,sys
if hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest()!='4a263e4d73f1111a6a52ef2c96961f579726e518fec48e93c9472c760a1dce30':
    sys.exit('Unexpected chart checksum')
PY
helm upgrade --install monitoring "$chart" --kube-context kind-triploom -n monitoring --create-namespace \
  --set grafana.sidecar.dashboards.searchNamespace=ALL --set prometheus.prometheusSpec.retention=2h \
  --wait --timeout 7m
k -n triploom get secret triploom-runtime -o jsonpath='{.data.METRICS_TOKEN}' |
  python3 -c 'import base64,sys; sys.stdout.buffer.write(base64.b64decode(sys.stdin.read(),validate=True))' |
  k -n triploom create secret generic triploom-scrape --from-file=token=/dev/stdin --dry-run=client -o yaml |
  k -n triploom apply --server-side -f -
if ! k -n argocd get application.argoproj.io/triploom -o jsonpath='{.spec.source.helm.parameters[*].name}' | grep -qw serviceMonitor; then
  k -n argocd patch application.argoproj.io triploom --type=json \
    -p '[{"op":"add","path":"/spec/source/helm/parameters/-","value":{"name":"serviceMonitor","value":"true"}}]'
fi
k -n argocd annotate application.argoproj.io triploom argocd.argoproj.io/refresh=hard --overwrite
k -n triploom wait --for=create servicemonitor.monitoring.coreos.com/triploom --timeout=180s
k -n monitoring port-forward svc/monitoring-kube-prometheus-prometheus 19090:9090 >.private/prometheus.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..60}; do
  if curl -fsSG --data-urlencode 'query=count(triploom_agent_pending{namespace="triploom"})' http://127.0.0.1:19090/api/v1/query |
      python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"];sys.exit(0 if r and int(r[0]["value"][1])>=1 else 1)' 2>/dev/null &&
      curl -fsS http://127.0.0.1:19090/api/v1/rules | grep 'TriploomHighCPU' >/dev/null; then
    echo 'PASS Prometheus scrapes gateway metrics and loads Triploom rules'
    k -n monitoring rollout status deploy/monitoring-grafana --timeout=90s
    exit 0
  fi
  sleep 4
done
k -n monitoring get pods
k -n triploom get servicemonitor,prometheusrule
exit 1
