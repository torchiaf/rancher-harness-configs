#!/usr/bin/env bash
# Runs a checkout of rancher/rancher-ai-agent in a test Rancher, as a user would install it: the checkout's own chart
# (its MCP server included), its Python code, llm-mock – whose answers the tests control – and the UI extension.
#
#   deploy-ai-agent.sh <kubeconfig> <checkout> [helm argument…]
#
#   <kubeconfig>      the one the harness's deploy-rancher.sh printed (`KUBECONFIG=…`)
#   <checkout>        the working tree to run, e.g. the change's, or a worktree of main to compare with
#   [helm argument…]  for the chart, e.g. --set plan.enabled=true, --set mcp.image.tag=head
#
# No image is built (there is no Docker in the harness's pod): the published image of main provides Python and the
# dependencies, and the checkout's code is mounted over its own. When uv.lock differs from the image's, the dependencies
# it pins are installed when the pod starts. So a change of package/Dockerfile is not exercised.
#
# Run it again to deploy other code or other values: only what differs is replaced. Environment, all optional:
#   AI_AGENT_LLM_PROVIDER   openai, gemini, bedrock or generic-openai: a real model instead of llm-mock, with
#   AI_AGENT_LLM_MODEL, AI_AGENT_LLM_API_KEY, AI_AGENT_LLM_URL (a compatible endpoint), AI_AGENT_LLM_REGION (bedrock)
#   UI_EXTENSION=none       do not install the released UI extension: deploy-ui-extension.sh loads a changed one
#   AI_AGENT_IMAGE_TAG      the image that provides the dependencies (default head)
set -euo pipefail

export KUBECONFIG="${1:?usage: $0 <kubeconfig of the test Rancher> <checkout> [helm argument…]}"
SRC="$(cd "${2:?usage: $0 <kubeconfig of the test Rancher> <checkout> [helm argument…]}" && pwd)"
shift 2
WORK="${HOME}/.cache/deploy-ai-agent"
export PATH="${HOME}/.local/bin:$PATH"
NS=cattle-ai-agent-system
REGISTRY=stgregistry.suse.com
mkdir -p "$WORK"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

log() { echo "[deploy-ai-agent] $*" >&2; }
# kubectl and helm warn about an aggregated API Rancher serves while it starts (ext.cattle.io): noise, not errors.
quiet() { "$@" 2> >(grep -v 'memcache.go' >&2); }

command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" UV_NO_MODIFY_PATH=1 sh >&2
[ -f "$SRC/chart/agent/Chart.yaml" ] && [ -f "$SRC/app/main.py" ] || { log "$SRC is not a checkout of rancher-ai-agent"; exit 2; }

if ! quiet kubectl -n "$NS" rollout status deploy/llm-mock --timeout=5s >/dev/null 2>&1; then
  log "installing llm-mock"
  rm -rf "$WORK/rancher-ai-llm-mock"
  git clone -q --depth 1 https://github.com/rancher-sandbox/rancher-ai-llm-mock.git "$WORK/rancher-ai-llm-mock"
  quiet helm upgrade --install llm-mock "$WORK/rancher-ai-llm-mock/chart/llm-mock" -n "$NS" --create-namespace >/dev/null
  quiet kubectl -n "$NS" rollout status deploy/llm-mock --timeout=5m >/dev/null
fi

# The values, in a file: a key given as an argument would show in the process list.
if [ -n "${AI_AGENT_LLM_PROVIDER:-}" ]; then
  : "${AI_AGENT_LLM_MODEL:?AI_AGENT_LLM_MODEL is required with AI_AGENT_LLM_PROVIDER}"
  log "LLM: $AI_AGENT_LLM_PROVIDER ($AI_AGENT_LLM_MODEL)"
  jq -n '($ENV.AI_AGENT_LLM_API_KEY // "") as $key | ($ENV.AI_AGENT_LLM_URL // "") as $url | $ENV.AI_AGENT_LLM_MODEL as $model | $ENV.AI_AGENT_LLM_PROVIDER as $p
    | {activeLlm: $p, llmMock: {enabled: false}} + (
        if $p == "openai" then {openaiLlmModel: $model, openaiApiKey: $key, openaiUrl: $url}
        elif $p == "gemini" then {geminiLlmModel: $model, googleApiKey: $key}
        elif $p == "bedrock" then {bedrockLlmModel: $model, awsBedrock: {bearerToken: $key, region: ($ENV.AI_AGENT_LLM_REGION // ""), url: $url}}
        elif $p == "generic-openai" then {genericOpenaiLlmModel: $model, genericOpenaiApiKey: $key, genericOpenaiUrl: $url}
        else error("unknown AI_AGENT_LLM_PROVIDER: \($p)") end)' > "$TMP/llm.json"
else
  log "LLM: llm-mock"
  # The ollama client pointed at llm-mock, as rancher-ai-ui's CI does.
  jq -n '{activeLlm: "ollama", ollamaLlmModel: "mock", ollamaUrl: "http://localhost:11434", llmMock: {enabled: true, url: "http://llm-mock"}}' > "$TMP/llm.json"
fi

log "installing the chart of $SRC ($(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo '?'))"
quiet helm upgrade --install ai-agent "$SRC/chart/agent" -n "$NS" --create-namespace \
  --set global.cattle.systemDefaultRegistry="$REGISTRY" --set aiAgent.image.tag="${AI_AGENT_IMAGE_TAG:-head}" --set aiAgent.image.pullPolicy=Always \
  --set insecureSkipTls=true --set log.level=debug -f "$TMP/llm.json" "$@" >/dev/null

# The code, and what installs its dependencies when they are not the image's.
mkdir "$TMP/code"
tar -C "$SRC" --exclude=__pycache__ -cf - app pyproject.toml uv.lock | tar -C "$TMP/code" -xf -
[ ! -f "$SRC/__init__.py" ] || cp "$SRC/__init__.py" "$TMP/code/"
(cd "$SRC" && uv export --locked --no-default-groups --no-emit-project --format requirements.txt -q) > "$TMP/code/requirements.txt" ||
  { log "uv.lock does not match pyproject.toml: the image would not build either"; exit 1; }
tar -C "$TMP/code" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - . | gzip -9n > "$TMP/code.tgz"
HASH=$(sha256sum "$TMP/code.tgz" | cut -c1-16)
cat > "$TMP/unpack.py" <<'PY'
import filecmp, os, subprocess, sys, tarfile
tarfile.open("/src/code.tgz").extractall("/code", filter="data")
if not filecmp.cmp("/code/uv.lock", "/app/uv.lock", shallow=False):
    print("uv.lock differs from the image's: installing the dependencies", flush=True)
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "--no-cache-dir", "--no-deps", "--require-hashes",
                           "--target", "/code/.deps", "-r", "/code/requirements.txt"], env={**os.environ, "HOME": "/tmp"})
PY
# Not `kubectl apply`: its last-applied annotation would not fit.
quiet kubectl -n "$NS" create configmap ai-agent-code --from-file="$TMP/code.tgz" --from-file="$TMP/unpack.py" --dry-run=client -o json |
  quiet kubectl -n "$NS" apply --server-side --force-conflicts -f - >/dev/null

IMAGE=$(quiet kubectl -n "$NS" get deploy rancher-ai-agent -o jsonpath='{.spec.template.spec.containers[0].image}')
CONTAINER=$(quiet kubectl -n "$NS" get deploy rancher-ai-agent -o jsonpath='{.spec.template.spec.containers[0].name}')
# The Secret and ConfigMap the chart keeps the LLM settings in are read when the pod starts.
SETTINGS=$(quiet kubectl -n "$NS" get secret/llm-secret configmap/llm-config -o json | jq -S '[.items[].data]' | sha256sum | cut -c1-16)
jq -n --arg image "$IMAGE" --arg name "$CONTAINER" --arg hash "$HASH-$SETTINGS" '{spec: {template: {
    metadata: {annotations: {"ai-agent-code": $hash}},
    spec: {
      volumes: [{name: "ai-agent-src", configMap: {name: "ai-agent-code"}}, {name: "ai-agent-code", emptyDir: {}}],
      initContainers: [{name: "ai-agent-code", image: $image, imagePullPolicy: "Always", command: ["/usr/bin/python3", "/src/unpack.py"],
        securityContext: {allowPrivilegeEscalation: false, capabilities: {drop: ["ALL"]}},
        volumeMounts: [{name: "ai-agent-src", mountPath: "/src"}, {name: "ai-agent-code", mountPath: "/code"}, {name: "tmp-dir", mountPath: "/tmp"}]}],
      containers: [{name: $name,
        env: [{name: "PYTHONPATH", value: "/app/.deps:/usr/lib/python3.14/site-packages"}],
        volumeMounts: [{name: "ai-agent-code", mountPath: "/app"}]}]
    }}}}' > "$TMP/patch.json"
quiet kubectl -n "$NS" patch deploy rancher-ai-agent --type=strategic --patch-file "$TMP/patch.json" >/dev/null

log "waiting for the agent and the MCP server"
for d in rancher-ai-agent rancher-mcp-server; do
  if ! quiet kubectl -n "$NS" rollout status "deploy/$d" --timeout=8m >/dev/null; then
    log "$d did not start:"
    quiet kubectl -n "$NS" get pods >&2 || true
    quiet kubectl -n "$NS" logs "deploy/$d" --all-containers --tail=40 >&2 || true
    exit 1
  fi
done

if [ "${UI_EXTENSION:-released}" != none ] && ! quiet helm status rancher-ai-ui -n cattle-ui-plugin-system >/dev/null 2>&1; then
  log "installing the UI extension"
  quiet helm upgrade --install rancher-ai-ui rancher-ai-ui --repo https://rancher.github.io/rancher-ai-ui/ \
    -n cattle-ui-plugin-system --create-namespace --devel --wait --timeout 5m >/dev/null || log "the UI extension could not be installed: test the AI agent without the UI"
fi
quiet kubectl -n "$NS" get deploy rancher-ai-agent rancher-mcp-server -o jsonpath='{range .items[*]}{.metadata.name}{"="}{.spec.template.spec.containers[0].image}{"\n"}{end}'
echo "CODE=$HASH"
