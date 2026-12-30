# rancher-harness-configs

A collection of [Rancher Harness](https://github.com/torchiaf/rancher-harness) configurations, in one place.

## How it works

The harness is only the engine: it runs a pipeline of AI agents, each in a coding agent CLI (GitHub Copilot CLI, Claude
Code). What a pipeline does is up to its configuration – a folder with the steps, the agents and what they know. Each
folder here is one, complete and independent of the others.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/overview-dark.svg">
  <img src="images/overview-light.svg" alt="A configuration is a folder that Rancher Harness runs. The run inputs, such as an issue or a pull request, go into its pipeline of agents: one reads the task, others do the work at the same time, one checks it, and the work loops until it is good. An agent can be another harness. The result is a pull request, a review or anything else." width="860">
</picture>

## Configurations

The README of each one has its pipeline, its settings and the credentials it needs.

### Implementers

They turn an issue into a draft pull request.

| Configuration | What its pipeline does |
|---|---|
| [rancher-ai-ui-implementer](./rancher-ai-ui-implementer) | **Implements issues** of [`rancher/rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui): reads the issue and its designs, writes the change and its tests, reviews it, tests it until it passes, opens a draft pull request |
| [rancher-ai-agent-implementer](./rancher-ai-agent-implementer) | **Implements issues** of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent): reproduces the issue, designs and writes the change, reviews it, talks to the assistant until it works, opens a draft pull request |
| [rancher-ai-assistant-implementer](./rancher-ai-assistant-implementer) | **Implements issues that need both** of the above: agrees on what the UI and the AI agent say to each other, has each side written by its own harness at the same time, tests the two together, opens two linked draft pull requests |

### Reviewers

They review a pull request. They never submit the review: they can file it on GitHub as pending, for you to read and
submit.

| Configuration | What its pipeline does |
|---|---|
| [rancher-dashboard-reviewer](./rancher-dashboard-reviewer) | **Reviews pull requests** of [`rancher/dashboard`](https://github.com/rancher/dashboard), and tries them in a browser |
| [rancher-ai-agent-reviewer](./rancher-ai-agent-reviewer) | **Reviews pull requests** of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent), and talks to the assistant they change |
| [rancher-ai-mcp-reviewer](./rancher-ai-mcp-reviewer) | **Reviews pull requests** of [`rancher/rancher-ai-mcp`](https://github.com/rancher/rancher-ai-mcp), and calls the tools they change on a real Rancher |

### Used by other harnesses

| Configuration | What its pipeline does |
|---|---|
| [rancher-shell-adapter](./rancher-shell-adapter) | Adapts the Rancher shell to what an extension needs. **A mock for now**: it reports the pull request it would open |

## Use one

They need Rancher Harness **2.2.1 or later**: with an older one, the agents do not find the videos they expect to attach.

### On your machine

With this repository next to a checkout of the harness:

```bash
git clone https://github.com/torchiaf/rancher-harness
git clone https://github.com/torchiaf/rancher-harness-configs
cd rancher-harness && npm install

echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/<configuration>/harness.config.json" > .env
npm run setup      # the agent CLI, the model, the credentials and your checkout of the repository the agents work in
npm start          # the dashboard, on http://localhost:4848
```

### In a cluster

Give the harness chart this repository and the folder:

```bash
helm install <release> oci://ghcr.io/torchiaf/charts/rancher-harness --version <x.y.z> -n <namespace> --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=<configuration> \
  --set-file settingsFile=./harness.settings.json
```

A harness runs one configuration. To use several, install one release for each, in its own namespace.

## What is in a configuration

```text
harness.config.json      the pipeline: steps, loop, limits, runners, run inputs, the repository the agents work in, if any, and its page (`url`)
agents/<name>/           an agent: SKILL.md (what it knows and does) and agent.json (settings, tools, output)
mcp/mcp.json             the MCP servers its agents use
tools/                   its own tools, if any
README.md
```

To add one, copy the folder closest to what you want and adapt it: see
[Writing a configuration](https://github.com/torchiaf/rancher-harness/blob/main/docs/configurations.md). Each folder stands
on its own: it must work when it is installed, or copied elsewhere, without the others.

Keep credentials out of this repository: they belong in the harness's settings.
