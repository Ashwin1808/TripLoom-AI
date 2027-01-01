#!/usr/bin/env bash
# Generate a local, independent repository. No credential files and no remote.
set -euo pipefail
cd "$(dirname "$0")/.."
dest=${1:?Supply a new destination directory}
mkdir "$dest"
mkdir "$dest/deploy"
cp -R deploy/triploom deploy/gitops deploy/eks.yaml "$dest/deploy/"
cp deploy/production.example.yaml "$dest/deploy/production.yaml"
cat >"$dest/README.md" <<'DOC'
# Triploom desired state

Set the public environment values in deploy/production.yaml. Protect main with required review.
The release job will propose deploy/release.json with three verified ECR digests. Keep secrets in your secret store.
Before installing the Argo project and Application, replace both repository URLs and complete cluster bootstrap.
See infra/aws/README.md in the TripLoom-AI source tree. Review chart changes separately from image promotions.

    helm template triploom deploy/triploom -n triploom -f deploy/eks.yaml -f deploy/production.yaml -f deploy/release.json

To roll back, revert the promotion through a reviewed pull request. Check database compatibility first.
DOC
git -C "$dest" init -q -b main
git -C "$dest" add README.md deploy
git -C "$dest" -c user.name=Triploom -c user.email=lab@example.invalid commit -qm 'Bootstrap desired state'
