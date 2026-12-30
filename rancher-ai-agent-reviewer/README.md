# rancher-ai-agent-reviewer

An AI pipeline that reviews pull requests of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent)
(Rancher's AI assistant). Each question a reviewer asks – is it correct, does it do what was asked, could it be
simpler, what does it break for the UI, the MCP server or an upgrade, is it safe, what does the model receive, is it
tested – is a separate agent, so one question does not crowd out the others. Then the pull request's AI agent is installed in a
real Rancher and talked to. The findings are merged into one short review, which can be filed on the pull request as a
**pending** GitHub review: it is never submitted, the person it is filed for reads it and submits it.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## Pipeline

| Step | Agent | What it does |
|---|---|---|
| `context` | PR Reader | Fetches the pull request, its diff, the issues it links (often in `rancher-ai-ui` or `rancher-ai-mcp`), the existing comments with their threads (resolved or not), the CI results and the related pull requests of the other two repositories into the run's `review/` folder; checks out its head; decides the scope (`code`, `dependency-only`, `ci-only`, `docs-only`); writes the numbered acceptance criteria, each linked to the words that ask for it. |
| `acceptance` | Acceptance | Checks each criterion in the tests and the code; files those not fully met. Then checks each earlier review comment – of people and bots – that was resolved or answered "fixed": when the problem is still there, it is filed with the link to its thread. Declined points stay closed, open ones are not repeated. The general remarks of a review, which belong to no line, get a verdict too. |
| `bugs` | Bugs | The base review: lost errors, conversations left invalid, interrupts and resumes, async code, state shared between users. Never style. |
| `simplify` | Simplicity | A meaningfully simpler way to write what the pull request adds, proven to behave the same. |
| `contracts` | Contracts | What the change breaks for whoever is on the other side: the chat UI's protocol, the REST API, the MCP server's tools, the modes the author did not run, stored chats, chart values and CRDs of installations that upgrade. |
| `security` | Security | What a user, a tool's result or a remote server could make the code do: other rights, a skipped confirmation, another user's chat, a leaked token. |
| `llm` | LLM Behaviour | What the model receives before and after: contradicting prompts, context size, calls per turn, differences between providers. |
| `tests` | Test Coverage | For each new behaviour, a test that fails without the change – proven by reverting it in a worktree. |
| `rancher` | Test Rancher | Creates the reviewer's own test Rancher, or reuses it when it is up (the harness's bundled `deploy-rancher.sh`), and reports its URL. |
| `edit` | Review Editor | Merges the findings, drops the cases that do not happen in practice and what main already had, marks what is not blocking, strips suggested fixes, cuts each comment to one or two lines. Writes `review/REVIEW.md`. |
| `tester` | Tester | Installs the pull request's AI agent in the test Rancher and talks to it, in each mode the change reaches (one agent, supervisor, planner), over the WebSocket and in the UI; compares with `main`; files every bug found; reproduces the review's claims, holding back those it cannot. |
| `publish` | Review Publisher | **Off by default.** Files the review as a pending GitHub review. Never submits it. |

The seven review steps run in parallel, after `context`; `rancher` starts with them, so the test Rancher boots while the code
is reviewed.

The run input is the pull request's URL (`issue`, e.g. `https://github.com/rancher/rancher-ai-agent/pull/624`). One of its
commit URLs (`…/pull/<N>/commits/<sha>`) reviews the pull request as it was at that commit, with its discussion cut
there: a way to check the review finds the bugs a person found and the author fixed later. Such a review is never filed.

```text
harness.config.json          steps, limits, runners, run input, checkout
agents/<name>/               each agent (SKILL.md + agent.json)
tools/deploy-ai-agent.sh     runs a checkout of rancher-ai-agent in the test Rancher
tools/ai-agent-chat.ts       talks to it as the UI does – one conversation, or a file of them – and controls llm-mock's answers
mcp/mcp.json                 MCP servers: Playwright (headless; the browser sidecar's Chrome in a cluster)
```

## What is filed, and what is not

- **Only what happens in reality.** Someone must be able to meet the problem in an installation people run. A failure that is only possible –
  an input nothing sends, a chain of unlikely events – is not a finding, even when a test can reproduce it.
- **The code stays simple.** The code of the agent must be easy to read and to manage: no comment asks for a complicated change that only
  covers a very rare case. The exception is a security problem somebody can trigger on purpose.
- **Problems of some models only** name them at the start of the comment. When they are few or not important – a preview, an old, a small local
  or a custom model – the comment is marked **Non-blocking**. The important ones are the current OpenAI and Gemini models the product offers and
  Claude on Bedrock.

What was left out, and why, is in the run's `review/REVIEW.md` and in the Review Editor's artifact (`removed`).

## How the AI agent is tested

As the repository's own end-to-end CI does, minus the image build (there is no Docker in the harness's pod):

- **the agent**: the pull request's own chart, on the published `head` image, with the pull request's code mounted over the image's. When its
  `uv.lock` differs from the image's – most of the time, as dependencies are updated daily – they are installed when the pod starts (about a
  minute). A change of `package/Dockerfile` is therefore reviewed, but not run;
- **the MCP server** ([`rancher-ai-mcp`](https://github.com/rancher/rancher-ai-mcp)): the version the chart installs, or another one
  (`--set mcp.image.tag=…`) when the two change together;
- **the model**: [`llm-mock`](https://github.com/rancher-sandbox/rancher-ai-llm-mock), whose answers the tester decides, so what is tested is the agent. With the
  *Real model* settings, a real one too, for changes of prompts and providers;
- **the UI** ([`rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui)): its released extension.

`tools/ai-agent-chat.ts` can be used by hand against any Rancher with the AI agent:

```bash
export TEST_RANCHER_API=https://<rancher> TEST_USERNAME=admin TEST_PASSWORD=…
node tools/ai-agent-chat.ts send "List the pods in the default namespace" "Which one restarted most?"
```

## Settings

- **GitHub token** – the agents use `gh` with the GitHub token of the Settings (`GH_TOKEN`, the Copilot runner's): it
  must be able to read the pull requests and issues of the rancher organization's public repositories.
- **Test Rancher / Tester** – `TEST_USERNAME`, `TEST_PASSWORD`: the admin login of the reviewer's own test
  Rancher. In a cluster it runs in a namespace the harness chart creates for it: install with that namespace in
  `rbac.namespaces` and in the agent's `TEST_RANCHER_NAMESPACE` setting, one no other harness release uses (e.g.
  `rancher-harness-ai-agent-reviewer-test`); locally it is a Docker container. `TEST_RANCHER_IMAGE` (optional) picks the release line.
- **Tester** – `AI_AGENT_LLM_PROVIDER`, `AI_AGENT_LLM_MODEL`, `AI_AGENT_LLM_API_KEY` (optional; `AI_AGENT_LLM_URL`, `AI_AGENT_LLM_REGION`): a real model to also test with. It costs tokens.
- **Review Publisher** – `REVIEW_TOKEN`: the token of the person the review is filed for, with "Pull requests: write" on
  rancher/rancher-ai-agent. Empty: `GH_TOKEN`. `REVIEW_MEDIA_REPO` (optional): a public repository you own (`owner/name`) for the recordings of
  bugs seen in the UI: they are uploaded in an issue there (its issues must be turned on), and play in the comments. Turn the step on with its **Enabled** setting, or per run.

**The node must allow enough inotify instances.** Each Rancher uses many, and Linux allows 128 per user by default: where one or two already run, a new one
fails to start ("too many open files" in its k3s log). Raise it on the node: `sysctl -w fs.inotify.max_user_instances=512` (the CI of rancher-ai-agent does the same), and
in `/etc/sysctl.d/` to keep it.

The agents work in a checkout of rancher/rancher-ai-agent (`checkout.path`, `../rancher-ai-agent-review` by default – **not** the clone you develop in: the
pull request is checked out there). In a cluster the harness clones it. Its setup installs [uv](https://docs.astral.sh/uv/) when it is missing, then
Python 3.14 and the dependencies.

## Run it

```bash
git clone https://github.com/rancher/rancher-ai-agent ../rancher-ai-agent-review
(cd ../rancher-ai-agent-review && uv sync --locked --all-groups --python 3.14)
cd ../rancher-harness
RANCHER_HARNESS_CONFIG=../rancher-ai-agent-reviewer/harness.config.json \
RANCHER_HARNESS_SETTINGS=$PWD/harness.settings.ai-agent-reviewer.json \
RANCHER_HARNESS_RUNS=$PWD/.runs-ai-agent-reviewer \
  node src/cli.ts dashboard --port 4852
```

or a run from the command line:
`node src/cli.ts run --config ../rancher-ai-agent-reviewer/harness.config.json --input issue=https://github.com/rancher/rancher-ai-agent/pull/<N>`.
Add `--disable rancher tester` to review the code only, without a test Rancher.

In a cluster, install the harness chart with this repository as its configuration:

```bash
node src/cli.ts bundle ../rancher-ai-agent-reviewer --out ~/ai-agent-reviewer.values.json
helm upgrade --install rancher-harness-ai-agent-reviewer ./chart/rancher-harness -n rancher-harness-ai-agent-reviewer --create-namespace -f ~/ai-agent-reviewer.values.json \
  --set "rbac.namespaces={rancher-harness-ai-agent-reviewer-test}" --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-agent-reviewer-test
```

It is standalone: its own namespace, its own test Rancher (in a namespace no other harness release uses) and its own settings.

## Credits

The structure and the review method come from
[rancher-dashboard-reviewer](../rancher-dashboard-reviewer), which credits the
rancher/dashboard skills of [Workbench](https://github.com/marcelofukumoto/workbench) ([`codyrancher/ai-skills`](https://github.com/codyrancher/ai-skills)).
