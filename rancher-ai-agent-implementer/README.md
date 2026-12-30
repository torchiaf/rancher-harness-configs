# rancher-ai-agent-implementer

Implements GitHub issues of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent), the service behind Rancher's AI
assistant: from the issue to a tested, **draft** pull request.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

```text
issue ─► design ─┬─► implement ─► review ─► test ─► publish
                 └─► rancher ───────────────┘
```

| Step | Agent | What it does |
|---|---|---|
| `issue` | Issue Analyst | Reads the issue and what it links, and writes the acceptance criteria |
| `design` | Solution Designer | Reproduces the problem on the latest `main`, finds its cause, and picks the simplest solution |
| `rancher` | Test Rancher | Starts a test Rancher, or reuses it |
| `implement` | Implementer | Writes the tests, then the change, and what goes with it: API, chart, CRD, documents |
| `review` | Code Reviewer | Reads the change with fresh eyes, and reports only problems a user can meet |
| `test` | Tester | Runs the tests, then installs the changed AI agent in the test Rancher and talks to it |
| `publish` | Publisher | Pushes the branch to your fork, and opens the draft pull request |

### The loop

What the review and the tests find goes back to the Implementer, up to 3 times. A change that fails is never published.

### When it stops early

There is nothing to implement when:

- the issue is already done, or `main` already behaves as asked;
- it belongs to another repository;
- it is an epic or a spike.

### Without tests

Turn `test` off, or ask for no tests in the prompt. The draft pull request is still opened, with a **Not tested** warning at the top.

### Existing pull requests

When the issue already has an open pull request, the run continues it: new commits go to its branch.

To only review and test that pull request as it is, turn `implement` off. `publish` turns off with it.

### What it does not do

- **Change the other repositories.** When the UI or the MCP server must change too, the pull request says what they need. For the UI, there is
  [rancher-ai-ui-implementer](../rancher-ai-ui-implementer).
- **Cover every possible case.** The code must stay easy to read, so what hardly ever happens is left out.
- **Finish the pull request.** It stays a draft: you read it, and mark it ready.

## Before you start

You need:

- [Rancher Harness](https://github.com/torchiaf/rancher-harness), with GitHub Copilot CLI or Claude Code;
- a fork of `rancher/rancher-ai-agent`: a real fork on GitHub, not a copy;
- for the test Rancher: Docker on your machine, or privileged pods in a cluster.

## Run it

### On your machine

With this repository next to a checkout of the harness:

```bash
cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-ai-agent-implementer/harness.config.json" > .env
npm run setup               # agent CLI, model, credentials, checkout
node src/cli.ts prepare     # clones the repository, if you have no checkout
npm start                   # the dashboard, on http://localhost:4848
```

Then click **New run**, and give it the GitHub issue. A checkout of yours must have no uncommitted changes.

Or start it from the command line:

```bash
node src/cli.ts run --issue https://github.com/rancher/rancher-ai-agent/issues/<number> --runner copilot
```

| Add | To |
|---|---|
| `--disable publish` | push nothing |
| `--disable rancher test` | stop after the review, without a test Rancher |

### In a cluster

`harness.settings.json` is the file `npm run setup` writes:

```bash
helm install rancher-harness-ai-agent-implementer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-harness-ai-agent-implementer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-ai-agent-implementer \
  --set "rbac.namespaces={rancher-harness-ai-agent-implementer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-agent-implementer-test \
  --set-file settingsFile=./harness.settings.json
```

The test Rancher runs in the namespace of `rbac.namespaces`, which the chart creates. Where one or two Ranchers already run, allow more inotify
instances on the node, or it does not start:

```bash
sysctl -w fs.inotify.max_user_instances=512
```

## Settings

Set them on the **Agents** page of the dashboard, or with `npm run settings -- set env.<KEY> <value>`.

### Required

| Setting | Used by | What it is |
|---|---|---|
| `PUSH_REPO` | Publisher | Your fork of `rancher/rancher-ai-agent`: `owner/repo`, or its URL |
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, Tester | The admin login of the test Rancher |

### Optional

| Setting | Used by | What it is |
|---|---|---|
| `GH_TOKEN` | Copilot, `gh` | A GitHub token with the permission *Copilot Requests*, that can read the public repositories of the rancher organization. Empty: the `copilot` and `gh` logins |
| `PUSH_TOKEN` | Publisher | A token that can push to the fork and open pull requests (classic, `public_repo`). Empty: the `gh` login |
| `TEST_RANCHER_NAMESPACE` | Test Rancher | In a cluster: where the test Rancher runs. No other harness may use it |
| `TEST_RANCHER_IMAGE` | Test Rancher | Which Rancher, e.g. `rancher/rancher:v2.15-head` |
| `AI_AGENT_LLM_PROVIDER`, `AI_AGENT_LLM_MODEL`, `AI_AGENT_LLM_API_KEY`, `AI_AGENT_LLM_URL`, `AI_AGENT_LLM_REGION` | Tester | A real model to also test with. It costs tokens |

## Good to know

### Videos in the pull request

When the change shows in the chat, the Tester records it. For the video to be attached to the pull request:

- the owner of `PUSH_TOKEN` needs push access to `rancher/rancher-ai-agent`;
- `gh` needs the option `--attach` (2.108 has it).

Without them, the pull request has no video.

On your machine, recording also needs a Chrome with remote debugging:

```bash
google-chrome --headless=new --remote-debugging-port=9222
```

and `BROWSER_CDP_URL=http://127.0.0.1:9222` in the `.env` of the harness. In a cluster, the chart brings its own browser.

### How the change is tested

- **As the end-to-end CI of the repository does**, without building the image: the changed code runs on the published `head` image, with the
  chart of the change. So a change of `package/Dockerfile` is not tested.
- **With a fake model**: [`llm-mock`](https://github.com/rancher-sandbox/rancher-ai-llm-mock), whose answers the Tester decides. With a real one too,
  when you set it.
- **With the released UI.**
- **Fast checks first**: when they fail, or the review found something to fix, the test Rancher is not used.
- **In a limited time**: about 15 minutes, then 8 for each later iteration. The report says what was left out.

### Called by another harness

[rancher-ai-assistant-implementer](../rancher-ai-assistant-implementer) starts runs here. It uses two inputs that are not in **New run**:

| Input | What it does |
|---|---|
| `brief` | Hands over the analysis of the issue. Turn `issue` off with it |
| `pullRequest` | `n/a`: push the branch, and open no pull request |

With no pull request to attach them to, the videos are uploaded to your fork, in the closed issue *Recordings of changes*. Keep it: the pull requests play the videos from there. Turn on the issues of the fork
(**Settings → General → Features**): GitHub turns them off in a new fork.

## Files

```text
harness.config.json          the pipeline: steps, loop, limits, runners, run inputs, checkout
agents/<name>/               each agent: SKILL.md and agent.json
mcp/mcp.json                 the MCP servers: Playwright
tools/run-tests.sh           runs the tests of the repository
tools/deploy-ai-agent.sh     runs a checkout of rancher-ai-agent in the test Rancher
tools/ai-agent-chat.ts       talks to the AI agent as the UI does, and controls the answers of llm-mock
```
