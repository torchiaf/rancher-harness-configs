#!/usr/bin/env bash
# Builds a checkout of rancher/rancher-ai-ui and developer-loads it into the dashboard of a test Rancher, as the CI of
# rancher-ai-ui does. The browser loads it from this machine (or pod), so it must run next to it.
#
#   deploy-ui-extension.sh up <kubeconfig> <checkout>     build, serve and register it; replaces the one loaded before
#   deploy-ui-extension.sh down <kubeconfig>              unregister it and stop serving it
#
# The checkout needs its dependencies: `yarn install --frozen-lockfile --production=false`.
# In a Rancher that is not Prime the browser must set the flag, as the UI's own e2e tests do (cypress/support/e2e.ts).
set -euo pipefail

COMMAND=${1:-}
if [ $# -lt 2 ] || { [ "$COMMAND" = up ] && [ $# -lt 3 ]; }; then
  echo "usage: $0 up <kubeconfig> <checkout> | down <kubeconfig>" >&2
  exit 2
fi
export KUBECONFIG=$2 PATH="$HOME/.local/bin:$PATH"
WORK="$HOME/.cache/deploy-ui-extension"
NS=cattle-ui-plugin-system
mkdir -p "$WORK"

log() { echo "[deploy-ui-extension] $*" >&2; }
quiet() { "$@" 2> >(grep -v 'memcache.go' >&2); }

down() {
  if [ -f "$WORK/pid" ]; then
    # Its own process group: `yarn` starts the server as a child.
    kill -- "-$(cat "$WORK/pid")" 2>/dev/null || true
    rm -f "$WORK/pid"
  fi
  quiet kubectl -n "$NS" delete uiplugin -l harness=developer-load --ignore-not-found >/dev/null
}

case "$COMMAND" in
  down) down ;;
  up)
    SRC=$(cd "$3" && pwd)
    [ -d "$SRC/node_modules/@rancher/shell" ] || { log "no dependencies in $SRC: run yarn install there first"; exit 2; }
    down
    # The released extension would be loaded next to it.
    quiet helm uninstall rancher-ai-ui -n "$NS" >/dev/null 2>&1 || true
    log "building the extension of $SRC ($(git -C "$SRC" rev-parse --short HEAD))"
    (cd "$SRC" && rm -rf dist-pkg && yarn build-pkg rancher-ai-ui) > "$WORK/build.log" 2>&1 || { log "the build failed:"; tail -40 "$WORK/build.log" >&2; exit 1; }

    PORT=8080
    while (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; do PORT=$((PORT + 1)); done
    (cd "$SRC" && PORT=$PORT exec setsid nohup yarn serve-pkgs) > "$WORK/serve.log" 2>&1 < /dev/null &
    echo $! > "$WORK/pid"
    for _ in $(seq 60); do curl -sf -m 5 -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 2; done
    PKG=$(curl -sf "http://127.0.0.1:$PORT/" | jq -r '.[0] | "\(.name) \(.version) \(.main)"') || { log "the extension is not served:"; tail -20 "$WORK/serve.log" >&2; exit 1; }
    read -r NAME VERSION MAIN <<<"$PKG"

    quiet kubectl create namespace "$NS" --dry-run=client -o yaml | quiet kubectl apply -f - >/dev/null 2>&1 || true
    quiet kubectl apply -f - >/dev/null <<EOF
apiVersion: catalog.cattle.io/v1
kind: UIPlugin
metadata: { name: "$NAME-$VERSION", namespace: $NS, labels: { harness: developer-load } }
spec:
  plugin:
    name: $NAME-developer-load
    version: "$VERSION"
    endpoint: http://127.0.0.1:$PORT/$NAME-$VERSION/$MAIN
    noCache: true
    metadata: { direct: "true", catalog.cattle.io/ui-extensions-version: ">= 3" }
EOF
    echo "EXTENSION=$NAME-$VERSION"
    echo "SERVED=http://127.0.0.1:$PORT"
    ;;
  *) echo "unknown command: $COMMAND" >&2; exit 2 ;;
esac
