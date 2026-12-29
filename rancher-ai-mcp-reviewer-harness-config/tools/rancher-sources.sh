#!/usr/bin/env bash
# The sources a claim about Rancher is checked against, as shallow clones shared by every run and every reviewer:
# rancher/rancher and rancher/webhook at the released version the tools have to work with, and main of the two
# projects that use the MCP server's answers.
#
#   rancher-sources.sh            prints one `<NAME>=<folder>` per line: RANCHER, WEBHOOK, AGENT, UI
#
# Environment, optional: RANCHER_SOURCES_VERSION, a tag of rancher/rancher, e.g. v2.16.0 (default: its latest release).
set -euo pipefail

ROOT="${HOME}/.cache/rancher-sources"
mkdir -p "$ROOT"
# Reviewers run at the same time: one of them clones, the others wait for it.
exec 9> "$ROOT/.lock"; flock -w 600 9

# clone <repository> <branch or tag>: prints its folder.
clone() {
  local dir="$ROOT/${1##*/}@${2//\//-}"
  if [ ! -d "$dir" ]; then
    echo "[rancher-sources] cloning $1 at $2" >&2
    rm -rf "$dir.tmp"
    git -c advice.detachedHead=false clone -q --depth 1 -b "$2" "https://github.com/$1" "$dir.tmp" >&2
    mv "$dir.tmp" "$dir"
  elif [ "$2" = main ] && [ -n "$(find "$dir/.git/HEAD" -mmin +360 2>/dev/null)" ]; then
    # A main older than a few hours: update it, or keep it when that fails.
    git -C "$dir" fetch -q --depth 1 origin main >&2 && git -C "$dir" reset -q --hard FETCH_HEAD >&2 && touch "$dir/.git/HEAD" || true
  fi
  echo "$dir"
}

VERSION="${RANCHER_SOURCES_VERSION:-}"
[ -n "$VERSION" ] || VERSION=$(gh api repos/rancher/rancher/releases/latest --jq .tag_name)
RANCHER=$(clone rancher/rancher "$VERSION")
echo "RANCHER=$RANCHER"
# The webhook that version installs, e.g. `webhookVersion: 111.0.1+up0.12.1` → v0.12.1.
WEBHOOK_VERSION=$(sed -n 's/^webhookVersion:.*+up\([0-9a-z.-]*\).*/v\1/p' "$RANCHER/build.yaml")
echo "WEBHOOK=$(clone rancher/webhook "${WEBHOOK_VERSION:-main}")"
echo "AGENT=$(clone rancher/rancher-ai-agent main)"
echo "UI=$(clone rancher/rancher-ai-ui main)"
