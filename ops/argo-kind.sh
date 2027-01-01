#!/usr/bin/env bash
# Adopt the Kind lab at the exact public revision that produced its local images.
set -euo pipefail
cd "$(dirname "$0")/.."
export KUBECONFIG="$PWD/.private/kind.kubeconfig"
k(){ kubectl --context kind-triploom "$@"; }
repo=https://github.com/Ashwin1808/TripLoom-AI.git
sha=$(git rev-parse HEAD)
image=$(k -n triploom get deploy web -o jsonpath='{.spec.template.spec.containers[0].image}')
tag=${image##*:}
[[ $tag =~ ^lab-[0-9]+$ ]]
model=$(k -n triploom get deploy inference -o jsonpath='{.spec.template.spec.containers[0].image}')
k create namespace argocd --dry-run=client -o yaml | k apply -f -
k apply --server-side -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/803c55c4f03d8800ec228b9c24dd302c23df2ec1/manifests/core-install.yaml
trap 'k get pods -n argocd; k -n argocd get application.argoproj.io/triploom -o jsonpath="{.status.conditions}"' ERR
k -n argocd rollout status sts/argocd-application-controller --timeout=300s
k -n argocd rollout status deployment/argocd-repo-server --timeout=300s
k apply -n argocd -f - <<YAML
apiVersion: argoproj.io/v1alpha1
kind: AppProject
metadata: {name: triploom}
spec:
  sourceRepos: ["$repo"]
  destinations: [{namespace: triploom, server: "https://kubernetes.default.svc"}]
  namespaceResourceWhitelist: [{group: "*", kind: "*"}]
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata: {name: triploom}
spec:
  project: triploom
  destination: {namespace: triploom, server: "https://kubernetes.default.svc"}
  source:
    repoURL: "$repo"
    targetRevision: "$sha"
    path: deploy/triploom
    helm:
      releaseName: triploom
      parameters:
        - {name: tag, value: "$tag", forceString: true}
        - {name: origin, value: "http://localhost:18080", forceString: true}
        - {name: inference.image, value: "$model", forceString: true}
  syncPolicy:
    automated: {selfHeal: true, prune: false}
YAML
k -n argocd wait --for=jsonpath='{.status.sync.status}'=Synced application.argoproj.io/triploom --timeout=220s
k -n argocd wait --for=jsonpath='{.status.health.status}'=Healthy application.argoproj.io/triploom --timeout=220s
k -n triploom scale deployment/catalog --replicas=1
k -n triploom wait --for=jsonpath='{.spec.replicas}'=2 deployment/catalog --timeout=160s
k -n triploom rollout status deployment/catalog --timeout=120s
echo 'PASS Argo CD restored the desired catalog replica count'
