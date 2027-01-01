#!/usr/bin/env bash
# No Kubernetes context, Git remote or cloud credentials involved.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
repo="$tmp/desired"
bash ops/export-gitops.sh "$repo"
reg=123456789012.dkr.ecr.ap-south-1.amazonaws.com
export GIT_AUTHOR_NAME=Lab GIT_COMMITTER_NAME=Lab GIT_AUTHOR_EMAIL=lab@example.invalid GIT_COMMITTER_EMAIL=lab@example.invalid
render(){
  helm template triploom "$repo/deploy/triploom" -n triploom -f "$repo/deploy/eks.yaml" \
    -f "$repo/deploy/production.yaml" -f "$repo/deploy/release.json"
}
for version in first second; do
  python3 - "$tmp" "$reg" "$version" <<'PY'
import hashlib,sys,pathlib
_,path,registry,version=sys.argv
for name in ('web','planner','catalog'):
    digest=hashlib.sha256((version+name).encode()).hexdigest()
    (pathlib.Path(path)/(name+'.txt')).write_text(f'{registry}/triploom-{name}@sha256:{digest}')
PY
  python3 ops/promote.py "$tmp" "$reg" "$(git rev-parse HEAD)" "$repo/deploy/release.json"
  render >"$tmp/$version"
  test "$(grep -c '@sha256:' "$tmp/$version")" -eq 3
  git -C "$repo" add deploy/release.json
  git -C "$repo" commit -qm "$version"
done
test "$(diff "$tmp/first" "$tmp/second" | grep -c '^> .*@sha256:')" = 3
git -C "$repo" revert --no-edit HEAD
render >"$tmp/rollback"
cmp "$tmp/first" "$tmp/rollback"
echo 'untrusted/web:latest' >"$tmp/web.txt"
if python3 ops/promote.py "$tmp" "$reg" "$(git rev-parse HEAD)" "$repo/deploy/release.json" 2>/dev/null; then exit 1; fi
echo '{}' >"$repo/deploy/release.json"
if render >/dev/null 2>&1; then exit 1; fi
echo 'PASS three digest changes, exact rollback, rejected wrong image and incomplete release'
