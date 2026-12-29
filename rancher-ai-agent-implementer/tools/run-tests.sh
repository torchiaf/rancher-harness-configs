#!/usr/bin/env bash
# Runs the tests of a checkout of rancher/rancher-ai-agent, as its CI does.
#
#   run-tests.sh <checkout>                      tests/unit, then tests/integration
#   run-tests.sh <checkout> <pytest argument…>   only those, e.g. tests/unit/routers/test_chat.py -k usage
#
# The integration tests listen on fixed ports (8001-8008), which another process or another run may be using. They run
# in a network namespace of their own where the system allows it, else one run at a time.
#
# Environment: PYTHON – the interpreter, for a worktree without an environment (default <checkout>/.venv/bin/python).
set -euo pipefail

ROOT=$(cd "${1:?usage: $0 <checkout> [pytest argument…]}" && pwd)
shift
PY="${PYTHON:-$ROOT/.venv/bin/python}"
[ -x "$PY" ] || { echo "✖ no Python environment at $PY: run \`uv sync --locked --all-groups --python 3.14\` in the checkout" >&2; exit 2; }
cd "$ROOT"

run() {
  if unshare -rn ip link set lo up 2>/dev/null; then
    unshare -rn sh -c 'ip link set lo up && exec "$@"' sh "$PY" -m pytest "$@"
  else
    flock -w 900 /tmp/rancher-ai-agent-integration.lock "$PY" -m pytest "$@"
  fi
}

if [ $# -gt 0 ]; then
  run "$@"
else
  code=0
  run tests/unit -q || code=$?
  run tests/integration -q || code=$?
  exit $code
fi
