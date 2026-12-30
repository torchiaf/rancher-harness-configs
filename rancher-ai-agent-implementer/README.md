# rancher-ai-agent-implementer

An AI pipeline that implements GitHub issues of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent)
(Rancher's AI assistant): it reads the issue, reproduces it on `main` and designs the change, writes it with its tests,
reviews it, runs it in a real Rancher and talks to it until it works, then opens a **draft** pull request from your fork.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## Pipeline

```text
issue ─► design ─┬─► implement ─► review ─► test ─► publish
                 └─► rancher ───────────────┘
```

| Step | Agent | What it does |
|---|---|---|
| `issue` | Issue Analyst | Reads the issue with its whole thread, and what it links in the three repositories of the assistant (the agent, [`rancher-ai-mcp`](https://github.com/rancher/rancher-ai-mcp), [`rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui)). Writes the acceptance criteria, each linked to the words that ask for it, and finds an open pull request to continue. **Stops the run** when the issue is already done, belongs to another repository, or is an epic or a spike. |
| `design` | Solution Designer | Starts from the latest `main`. Reproduces a bug with a test, finds its cause, follows the behaviour through the three modes (one agent, supervisor, planner) and to the UI, the MCP server, stored chats and upgrades, and picks the simplest solution with its test plan. **Stops the run** when `main` already behaves as asked. |
| `rancher` | Test Rancher | Creates a test Rancher, or reuses it when it is up (the harness's `deploy-rancher.sh`), while the change is written. |
| `implement` | Implementer | Writes the tests, then the change, and what goes with it (`openapi.yaml`, the chart, the CRD, the documents), on `harness/<issue>-<slug>` – or on the branch of the pull request that is already open. |
| `review` | Code Reviewer | Reads the change with fresh eyes before it is tested: real bugs, simpler code, forgotten modes, contracts, security, what the model receives, and whether the new tests fail without the change. Only what a user can meet, each point verified. |
| `test` | Tester | Runs the unit and integration tests. Then installs the changed AI agent in the test Rancher and talks to it over the WebSocket and, when the change shows there, in the UI: about ten conversations – one in each mode the change reaches, what the tests cannot show, what it could break. It has about 15 minutes, and 8 for a later iteration, which tries only what failed and what changed; what it left out is in its report. |
| `publish` | Publisher | Pushes the branch to your fork (`PUSH_REPO`) and opens a draft pull request that says what changed, how it was tested, with a video when it shows in the chat, and what the UI or the MCP server still need. |

What the review and the tests report goes back to `implement`, up to 3 times. Only a change that passed is published. The
fast checks come first: when they fail, or the review found something to fix, the test Rancher is not used at all.

With `implement` turned off for a run, `publish` is off too, and the review and the tests take the open pull request of the issue as
it is, when there is one.

Another harness can do the analysis and hand it over, as [rancher-ai-assistant-implementer](../rancher-ai-assistant-implementer)
does: with two inputs for sub-runs only, which are not in the New-run form: `brief` (the issue brief; turn the `issue` step off with
it) and `pullRequest` = `n/a` (push the branch, open no pull request).

```text
harness.config.json          steps, loop, limits, runners, run input, checkout
agents/<name>/               each agent (SKILL.md + agent.json)
tools/run-tests.sh           runs the repository's tests, whatever else uses their ports
tools/deploy-ai-agent.sh     runs a checkout of rancher-ai-agent in the test Rancher
tools/ai-agent-chat.ts       talks to it as the UI does – one conversation, or a file of them – and controls llm-mock's answers
mcp/mcp.json                 MCP servers: Playwright (headless; the browser sidecar's Chrome in a cluster)
```

## What it does not do

- **Change the other repositories.** When the UI or the MCP server must change too, the pull request says what they need and
  what users see until then. For the UI there is [rancher-ai-ui-implementer](../rancher-ai-ui-implementer).
- **Cover every possible case.** The code of the agent must stay easy to read and to manage, so no agent asks for code
  that handles what hardly ever happens.
- **Finish the pull request.** It stays a draft: you read it, and mark it ready.

## How the AI agent is tested

As the repository's end-to-end CI does, minus the image build (there is no Docker in the harness's pod): the change's own
chart on the published `head` image, with the changed code mounted over the image's and the dependencies of its
`uv.lock`. A change of `package/Dockerfile` is therefore not tested. The model is
[`llm-mock`](https://github.com/rancher-sandbox/rancher-ai-llm-mock), whose answers the Tester decides; with the *Real
model* settings, a real one too, for changes of prompts and providers. The UI is its released extension. It
runs only on Rancher Prime, so the Tester's browser sets the Prime flag, as the UI's own e2e tests do.

## Settings

| Setting | Used by | |
|---|---|---|
| `GH_TOKEN` | Copilot runner, `gh` | Must be able to read the public repositories of the rancher organization. |
| `PUSH_REPO` | Publisher | Required: your fork of `rancher/rancher-ai-agent` (`owner/repo` or its URL). It must be a fork on GitHub, not a copy: the Publisher checks it before it pushes. |
| `PUSH_TOKEN` | Publisher | Optional: a token with "Contents: write" on the fork that can open pull requests on `rancher/rancher-ai-agent` (a classic token with `public_repo`). Empty: the existing `gh` login. To attach the video of the change, its owner needs push access to `rancher/rancher-ai-agent`, and `gh` the option `--attach` (2.108 has it): without them, the pull request has no video. |
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, Tester | Required: the admin login the test Rancher gets. |
| `TEST_RANCHER_NAMESPACE` | Test Rancher | In a cluster: the namespace it runs in, one of the chart's `rbac.namespaces` that no other harness uses. |
| `TEST_RANCHER_IMAGE` | Test Rancher | Optional: the release line, e.g. `rancher/rancher:v2.15-head`. |
| `AI_AGENT_LLM_PROVIDER`, `AI_AGENT_LLM_MODEL`, `AI_AGENT_LLM_API_KEY`, `AI_AGENT_LLM_URL`, `AI_AGENT_LLM_REGION` | Tester | Optional: a real model to also test with. It costs tokens. |
| `<AGENT>_ENABLED` | every agent | Added by the harness: `PUBLISHER_ENABLED=false` keeps the change on its local branch. |

`PUSH_REPO` has the same name in [rancher-ai-ui-implementer](../rancher-ai-ui-implementer), with another fork: give each
harness its own settings.

The test Rancher runs in a Docker container locally. In a cluster it is a privileged pod, and **the node must allow enough inotify
instances**: `sysctl -w fs.inotify.max_user_instances=512` where one or two Ranchers already run.

## Run it

The agents work in a checkout of `rancher/rancher-ai-agent` (`checkout.path`, `../rancher-ai-agent` by default; the harness's `checkout`
setting overrides it). It must have no uncommitted changes. Where it is missing, `prepare` clones it and installs
[uv](https://docs.astral.sh/uv/), Python 3.14 and the dependencies.

```bash
git clone https://github.com/torchiaf/rancher-harness && cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=<path to this folder>/harness.config.json" > .env
npm run setup
node src/cli.ts prepare
npm start                # dashboard on http://localhost:4848: New run → GitHub issue
```

From the command line: `node src/cli.ts run --issue https://github.com/rancher/rancher-ai-agent/issues/<N> --runner copilot`.
Add `--disable publish` to push nothing, and `--disable rancher test` to stop after the review, without a test Rancher.

In a cluster:

```bash
helm install rancher-harness-ai-agent-implementer oci://ghcr.io/torchiaf/charts/rancher-harness --version <x.y.z> \
  -n rancher-harness-ai-agent-implementer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs --set config.git.path=rancher-ai-agent-implementer \
  --set "rbac.namespaces={rancher-harness-ai-agent-implementer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-agent-implementer-test \
  --set-file settingsFile=./harness.settings.json
```
