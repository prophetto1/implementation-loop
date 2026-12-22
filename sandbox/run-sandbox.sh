#!/usr/bin/env bash
# Run one Planning Pipeline run inside a disposable Docker container.
# Intended to be called inside WSL Ubuntu Docker (as root): see run-sandbox.ps1.
#
#   ./run-sandbox.sh <run-id> <fake|workers> [title]
#
# Mounts:
#   plugin dir   -> /pipeline/content/plugins/implementation-loop  (read-only)
#   skills dir   -> /pipeline/content/skills                     (read-only)
#   plugin/runs  -> /pipeline/out                                (read-write; artifacts land on host)
#   /work/repo   -> tmpfs for fake runs, or REPO_HOST (read-write copy) for workers
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_HOST="${PLUGIN_HOST:-$(cd "$HERE/.." && pwd)}"
if [[ -z "${SKILLS_HOST:-}" ]]; then
  if [[ -d "$PLUGIN_HOST/skills" ]]; then
    SKILLS_HOST="$(cd "$PLUGIN_HOST/skills" && pwd)"
  else
    SKILLS_HOST="$(cd "$PLUGIN_HOST/../../skills" && pwd)"
  fi
fi
IMAGE="${PIPELINE_SANDBOX_IMAGE:-implementation-loop-sandbox:dev}"
RUN_ID="${1:-sandbox-demo}"
MODE="${2:-fake}"
TITLE="${3:-Sandbox fake run}"
CONTAINER="pl-${RUN_ID}"

case "$MODE" in
  fake)
    HARNESS_ARGS=(--harness fake)
    NET_ARGS=(--network none)
    REPO_MOUNT=(--tmpfs /work/repo:rw,size=512m)
    ;;
  workers)
    if [[ -z "${REPO_HOST:-}" ]]; then
      echo "workers mode needs REPO_HOST=<host path to a disposable copy of the target repo>" >&2
      exit 2
    fi
    HARNESS_ARGS=(--harness workers --cwd /work/repo)
    NET_ARGS=()
    REPO_MOUNT=(-v "${REPO_HOST}:/work/repo")
    ;;
  *)
    echo "usage: run-sandbox.sh <run-id> <fake|workers> [title]" >&2
    exit 2
    ;;
esac

mkdir -p "$PLUGIN_HOST/runs"

# Build the image on first use (cached afterwards).
docker build -t "$IMAGE" "$HERE"

docker run --rm --name "$CONTAINER" \
  --read-only --tmpfs /tmp:rw,size=256m \
  --cap-drop ALL --security-opt no-new-privileges \
  --cpus 2 --memory 2g \
  "${NET_ARGS[@]}" \
  -v "$PLUGIN_HOST:/pipeline/content/plugins/implementation-loop:ro" \
  -v "$SKILLS_HOST:/pipeline/content/skills:ro" \
  -v "$PLUGIN_HOST/runs:/pipeline/out" \
  "${REPO_MOUNT[@]}" \
  -w /work/repo \
  "$IMAGE" \
  node /pipeline/content/plugins/implementation-loop/runner/runner.mjs "$RUN_ID" \
    --title "$TITLE" \
    --db /pipeline/out/sandbox.db \
    --runs-root /pipeline/out \
    "${HARNESS_ARGS[@]}"
