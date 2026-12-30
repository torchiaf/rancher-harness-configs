# rancher-ai-assistant-implementer

Implements issues of Rancher's AI assistant that need **both** its chat UI ([`rancher/rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui))
and its AI agent ([`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent)): from the issue to two tested **draft** pull
requests, linked to each other.

It writes no code itself. Each side is written by the harness made for it: [rancher-ai-ui-implementer](../rancher-ai-ui-implementer) and
[rancher-ai-agent-implementer](../rancher-ai-agent-implementer).

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

```text
                ┌─► ui    (another harness) ─┐
issue ─► plan ──┤                            ├─► rancher ─► test ─► pull-requests
          ▲     └─► agent (another harness) ─┘               │
          └──────────── what does not work together ─────────┘
```

| Step | Agent | What it does |
|---|---|---|
| `issue` | Issues Analyst | Reads the issues of both sides, and writes one list of criteria. Stops the run when there is nothing to do |
| `plan` | Coordinator | Writes the **contract**, what the two sides say to each other, and a brief for each side |
| `ui` | Rancher AI UI Implementer | Has the UI written and tested by its harness |
| `agent` | Rancher AI Agent Implementer | Has the AI agent written and tested by its harness, at the same time |
| `rancher` | Test Rancher | Starts a test Rancher, or reuses it |
| `test` | Tester | Installs both changes in it, and tries them together in a browser. Says **which side** is wrong |
| `pull-requests` | Pull Requests | Opens the two draft pull requests, or updates the open ones, with the videos and which one to release first |

When only one side has to change, the other one is skipped.

### The contract

- **It comes before the code**: every message of the change, with exact examples. Both sides get the same file, and build their tests on it.
- **The sides cannot change it.** One that cannot follow it stops and says why. The Coordinator then writes the next version.

### The loop

What does not work together goes back to the Coordinator, up to 3 times. It decides which side has to change, and only that one runs again.

### Pull requests come last

Until the two work together, the two harnesses only push branches to your forks.

So without the joint test, no pull request is opened: do not turn `test` off, or ask for no tests in the prompt, when you want them.

### Questions between the sides

With **Interrupt Mode** on *Agents* or *All*, one side can ask the other. The answer comes, in this order, from:

1. the contract;
2. the run of the other side, which goes on with its work meanwhile;
3. you, with *All* only.

An answer explains the contract, and never changes it.

## Existing pull requests

An open pull request of the issue is continued: its side pushes new commits to its branch. Name the pull requests in the prompt when there are
several.

### To leave a side as it is

Turn it off in the *Agents* list of **New run**. Its open pull request, or `main` when there is none, is then used in the joint test:

| Turned on | What the run does |
|---|---|
| both sides | writes both |
| `agent` only | writes the AI agent, to fit the UI as it is |
| `ui` only | writes the UI, to fit the AI agent as it is |
| none | writes no code: tests the two pull requests together |

Nobody changes the code of a side that is off, so a problem there ends the run.

### To have it reviewed too

A side that is off is only tried in the joint test. To also have its harness review and test the pull request, with no new code, keep the side on
and turn off its *Implementer*: see [below](#choosing-the-agents-of-each-side).

### To leave the pull requests untouched

At the end, they are linked and say how they were tested. Turn `pull-requests` off to avoid it.

## Run it

It is made for a cluster, where each harness has its own test Rancher.

### 1. Install the two harnesses

See their READMEs: [rancher-ai-ui-implementer](../rancher-ai-ui-implementer) and [rancher-ai-agent-implementer](../rancher-ai-agent-implementer).
Each needs its own namespace, fork and `PUSH_TOKEN`.

### 2. Install this one

Find the addresses of the two, for the `_URL` settings:

```bash
kubectl get services --all-namespaces -l app.kubernetes.io/name=rancher-harness
```

`harness.settings.json` is the file `npm run setup` writes in the harness:

```bash
helm install rancher-harness-ai-assistant-implementer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-harness-ai-assistant-implementer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-ai-assistant-implementer \
  --set "rbac.namespaces={rancher-harness-ai-assistant-implementer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-assistant-implementer-test \
  --set settings.env.UI_IMPLEMENTER_URL=http://<service>.<namespace>.svc.cluster.local \
  --set settings.env.AI_AGENT_IMPLEMENTER_URL=http://<service>.<namespace>.svc.cluster.local \
  --set-string settings.initial.interruptMode=agents \
  --set-file settingsFile=./harness.settings.json
```

### 3. Start a run

Click **New run**, and give it the main issue. Add its ticket in the other repository, if there is one and the issue does not link it.

A run takes hours: each side is a whole run of its own, which you can follow in the dashboard of its harness.

### What the cluster needs

- **Memory**: up to three test Ranchers, about 3 GB each, on top of the three harnesses.
- **More inotify instances** on the node: `sysctl -w fs.inotify.max_user_instances=512`.

## Settings

Set them on the **Agents** page of the dashboard, or with `npm run settings -- set env.<KEY> <value>`.

### Required

| Setting | Used by | What it is |
|---|---|---|
| `UI_IMPLEMENTER_URL` | Rancher AI UI Implementer | The address of the harness with `rancher-ai-ui-implementer` |
| `AI_AGENT_IMPLEMENTER_URL` | Rancher AI Agent Implementer | The address of the harness with `rancher-ai-agent-implementer` |
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, Tester | The admin login of the test Rancher |

### Optional

| Setting | Used by | What it is |
|---|---|---|
| `UI_IMPLEMENTER_STEPS`, `AI_AGENT_IMPLEMENTER_STEPS` | the two sides | Which agents of that harness run: see [below](#choosing-the-agents-of-each-side) |
| `GH_TOKEN` | Copilot, `gh` | A GitHub token with the permission *Copilot Requests*, that can read the public repositories of the rancher organization. Empty: the `copilot` and `gh` logins |
| `PUSH_TOKEN` | Pull Requests | A token of the owner of the forks, that can open pull requests (classic, `public_repo`). Empty: the `gh` login |
| `TEST_RANCHER_NAMESPACE` | Test Rancher | In a cluster: where the test Rancher runs. No other harness may use it |
| `TEST_RANCHER_IMAGE` | Test Rancher | Which Rancher, e.g. `rancher/rancher:v2.15-head` |
| `AI_AGENT_LLM_PROVIDER`, `AI_AGENT_LLM_MODEL`, `AI_AGENT_LLM_API_KEY`, `AI_AGENT_LLM_URL`, `AI_AGENT_LLM_REGION` | Tester | A real model to also test with. It costs tokens |

### Choosing the agents of each side

On the **Agents** page, open the settings of a side and choose under *Its agents*. Your choice wins over the settings of that harness.

| Turned off | What changes |
|---|---|
| `implement` | Nothing is written: the open pull request is reviewed and tested as it is |
| `test` | The branch is pushed untested, and tried in the joint test only |
| `publish` | The branch is not pushed, so the run stops before the joint test |

`issue` and `jira` are off unless you turn them on, because the analysis is done here.

Outside the dashboard, write the setting as `<step>=on` or `<step>=off`, separated by commas: `components=on, deploy=off`.

## Good to know

### Update the three together

Before it starts a run on another harness, this one checks which configuration runs there.

### Cancelling

Cancelling a run here cancels the two it started. When one side fails, the other goes on, and a rerun picks it up.

### Videos in the pull requests

The videos of the joint test are attached to the pull requests. For that:

- the owner of `PUSH_TOKEN` needs push access to both repositories;
- `gh` needs the option `--attach` (2.108 has it).

The videos of each side are uploaded by its own harness, to the closed issue *Recordings of changes* of its fork: turn on the issues of both forks
(**Settings → General → Features**).

A video that cannot be uploaded is left out. The result of the step says so.

### The joint test has limited time

About 25 minutes, then 12 for each later iteration, which tries only what failed and what changed. The report says what was left out.

### On your machine

The three harnesses would share one test Rancher, and replace each other's AI agent in it. Run them one after the other, or use a cluster.

## Files

```text
harness.config.json              the pipeline: steps, loop, limits, runners, run inputs
agents/<name>/                   each agent: SKILL.md and agent.json
mcp/mcp.json                     the MCP servers: Playwright
tools/harness-run.ts             starts a run of another harness, and follows it
tools/deploy-ui-extension.sh     builds a checkout of the UI, and loads it in the test Rancher
tools/deploy-ai-agent.sh         runs a checkout of the AI agent in it
tools/ai-agent-chat.ts           talks to the AI agent as the UI does, and controls the answers of llm-mock
```
