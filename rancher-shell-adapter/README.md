# rancher-shell-adapter

Adapts the Rancher shell ([`rancher/dashboard`](https://github.com/rancher/dashboard)) to what an extension needs, such as
[`rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui): a generic component, or a change of the shell's API.

**A mock for now**: it reports the pull request it would open, and changes nothing.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

It is made to be called by another harness: the Shell Proposer of [rancher-ai-ui-implementer](../rancher-ai-ui-implementer) starts one run here for
each thing the shell is missing.

| Step | Agent | What it does |
|---|---|---|
| `adapt` | Shell Adapter | Reports the files, the branch and the pull request it would create |

### Run inputs

| Input | What it is |
|---|---|
| `component` | Required. The name of what is needed, e.g. `RcSideNavItem` |
| `proposal` | What it does, and its API |
| `reference` | Where the extension built it |
| `issue` | The GitHub issue of the extension |

## Run it

Run it next to the harness with `rancher-ai-ui-implementer`.

### On your machine

That harness uses port 4848. Give this one its own port, settings and runs:

```bash
cd rancher-harness && npm install && npm run build
RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-shell-adapter/harness.config.json \
RANCHER_HARNESS_SETTINGS=$PWD/harness.settings.shell-adapter.json \
RANCHER_HARNESS_RUNS=$PWD/.runs-shell-adapter \
  node src/cli.ts dashboard --port 4850
```

The other harness looks for it on `http://localhost:4850`, so its address needs no setting. Choose the agent CLI in the **Settings** of this one.

### In a cluster

**1. Install it**, in the namespace of the other harness:

```bash
helm install rancher-harness-shell-adapter oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-ai-ui-implementer \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-shell-adapter
```

**2. Give its address to the other harness**, in the settings of its Shell Proposer:

```text
SHELL_ADAPTER_HARNESS_URL=http://rancher-harness-shell-adapter.rancher-ai-ui-implementer.svc.cluster.local
```

## Files

```text
harness.config.json          the pipeline: steps, limits, runners, run inputs, checkout
agents/shell-adapter/        the agent: SKILL.md and agent.json
mcp/mcp.json                 no MCP servers yet
```
