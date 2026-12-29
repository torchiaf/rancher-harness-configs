# rancher-ai-mcp-reviewer-harness-config

An AI pipeline that reviews pull requests of [`rancher/rancher-ai-mcp`](https://github.com/rancher/rancher-ai-mcp), the MCP
server whose tools Rancher's AI assistant uses to read and change clusters. Each question a reviewer asks – is it correct,
does it do what was asked, could it be simpler, is it true about Rancher, does the model understand the tool, is the user
asked before a write, is it safe, is it tested – is a separate agent, so one question does not crowd out the others. Then
the pull request's server is run against a real Rancher and its tools are called. The findings are merged into one short
review, which can be filed on the pull request as a **pending** GitHub review: it is never submitted, the person it is
filed for reads it and submits it.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## Pipeline

| Step | Agent | What it does |
|---|---|---|
| `context` | PR Reader | Fetches the pull request, its diff, the issues it links (also in `rancher-ai-agent` and `rancher-ai-ui`), the existing comments with their threads (resolved or not), the CI results and the related pull requests of the other two repositories into the run's `review/` folder; checks out its head; runs the unit tests once; lists the tools it adds, changes and removes; decides the scope (`code`, `dependency-only`, `ci-only`, `docs-only`); writes the numbered acceptance criteria, each linked to the words that ask for it. |
| `acceptance` | Acceptance | Checks each criterion in the tests and the code; files those not fully met. Then checks each earlier review comment – of people and bots – that was resolved or answered "fixed": when the problem is still there, it is filed with the link to its thread. Declined points stay closed, open ones are not repeated. The general remarks of a review, which belong to no line, get a verdict too. |
| `bugs` | Bugs | The base review: errors that become wrong answers, unstructured objects, patches that do more than they say, plans that differ from what runs, paging, names and IDs. Never style. |
| `simplify` | Simplicity | A meaningfully simpler way to write what the pull request adds, proven to behave the same; a tool that need not exist. |
| `rancher-api` | Rancher API | Lists what the code assumes about Rancher – fields, labels, settings, endpoints, webhook rules, what a write triggers, which kinds of cluster – and checks each one in Rancher's source at the released version: true, false or not decided, with the line that proves it. |
| `tools` | Tool Design | Reads the tools as the model does: would it pick this one, what would it pass, what would it understand from the answer and the errors, and how many tokens does every request pay for it. |
| `contracts` | Contracts | What breaks on the other side: the plan and the confirmation the user sees, the agent, the UI's links, read-only mode, local MCP clients, the chart that starts the server. |
| `security` | Security | Whose rights are used, what one user leaves for another, secrets handed to the model, what is built from arguments, what runs on a node. |
| `tests` | Test Coverage | For each new behaviour, a test that fails without the change – proven by reverting it in a worktree – and fixtures that are what Rancher really answers. |
| `rancher` | Test Rancher | Creates the reviewer's own test Rancher, or reuses it when it is up (the harness's bundled `deploy-rancher.sh`), and reports its URL. |
| `edit` | Review Editor | Merges the findings, drops the cases that do not happen in practice, claims about Rancher without proof and what main already had, marks what is not blocking, strips suggested fixes, cuts each comment to one or two lines. Writes `review/REVIEW.md`. |
| `tester` | Tester | Runs the pull request's server against the test Rancher and calls the tools it touches, as an admin and as a standard user: compares the answers with `kubectl`, and what a write changed with what its plan showed; compares with the code before the pull request; files every bug found; reproduces the review's claims, holding back those it cannot. |
| `publish` | Review Publisher | **Off by default.** Files the review as a pending GitHub review. Never submits it. |

The eight review steps run in parallel, after `context`; `rancher` starts with them, so the test Rancher boots while the code is
reviewed.

The run input is the pull request's URL (`issue`, e.g. `https://github.com/rancher/rancher-ai-mcp/pull/219`). One of its
commit URLs (`…/pull/<N>/commits/<sha>`) reviews the pull request as it was at that commit, with its discussion cut
there: a way to check the review finds the bugs a person found and the author fixed later. Such a review is never filed.

```text
harness.config.json          steps, limits, runners, run input, target repo
agents/<name>/               each agent (SKILL.md + agent.json)
tools/mcp-tools.ts           runs the server of a checkout and uses its tools as the AI agent does
tools/rancher-sources.sh     the sources a claim about Rancher is checked against
mcp/mcp.json                 no MCP servers: the one under review is started by the tools
```

## What is filed, and what is not

- **Only what happens in reality.** Someone must be able to meet the problem in an installation people run. A failure that is only possible –
  an argument no model sends, two people changing the same thing in the same instant – is not a finding, even when a test can reproduce it.
- **Claims about Rancher come with the line that proves them.** Most wrong comments on this repository's pull requests said something false
  about Rancher. Without a line of its source, or the answer of a real Rancher, such a claim is not filed.
- **The code stays simple.** No comment asks for a complicated change that only covers a very rare case. The exception is a security problem
  somebody can trigger on purpose.
- **Problems of some models only** name them at the start of the comment. When they are few or not important – a preview, an old, a small local
  or a custom model – the comment is marked **Non-blocking**. The important ones are the current OpenAI and Gemini models the product offers and
  Claude on Bedrock.

What was left out, and why, is in the run's `review/REVIEW.md` and in the Review Editor's artifact (`removed`).

## How the tools are tested

The CI of the repository runs unit tests with fake clients; nothing calls a tool on a Rancher. The Tester does: `tools/mcp-tools.ts`
builds the pull request's server, starts it next to itself (no image, no installation) and calls its tools over HTTP with the token of
a user of the test Rancher. It can be used by hand, from a checkout of rancher-ai-mcp:

```bash
node <this repo>/tools/mcp-tools.ts list                     # the tools as the model gets them, their size, what looks wrong – no Rancher needed
node <this repo>/tools/mcp-tools.ts list --against ../main   # only what differs from another checkout

export TEST_RANCHER_API=https://<rancher> TEST_USERNAME=admin TEST_PASSWORD=…
node <this repo>/tools/mcp-tools.ts call createProjectPlan '{"cluster":"local","name":"web"}'
```

What it does not cover: the assistant itself (which tool a real model picks, how the confirmation looks in the chat), and other clusters – the
test Rancher only has `local`. Clusters without nodes and objects made by hand stand in for them where they can; the rest is reported as not tested.

## Settings

- **GitHub token** – the agents use `gh` with the GitHub token of the Settings (`GH_TOKEN`, the Copilot runner's): it
  must be able to read the pull requests and issues of the rancher organization's public repositories.
- **Test Rancher / Tester** – `TEST_USERNAME`, `TEST_PASSWORD`: the admin login of the reviewer's own test Rancher. In a cluster
  it runs in a namespace the harness chart creates for it: install with that namespace in `rbac.namespaces` and in the agent's
  `TEST_RANCHER_NAMESPACE` setting, one no other harness release uses (e.g. `rancher-harness-ai-mcp-reviewer-test`); locally it is a Docker
  container. `TEST_RANCHER_IMAGE` (optional) picks the release line.
- **Review Publisher** – `REVIEW_TOKEN`: the token of the person the review is filed for, with "Pull requests: write" on
  rancher/rancher-ai-mcp. Empty: `GH_TOKEN`. Turn the step on with its **Enabled** setting, or per run.

**The node must allow enough inotify instances.** Each Rancher uses about 40, and Linux allows 128 per user by default: where one or two already
run, a new one fails to start ("too many open files" in its k3s log). Raise it on the node: `sysctl -w fs.inotify.max_user_instances=512`, and in
`/etc/sysctl.d/` to keep it.

The agents work in a checkout of rancher/rancher-ai-mcp (`target.path`, `../rancher-ai-mcp-review` by default – **not** the clone you develop in: the
pull request is checked out there). In a cluster the harness clones it. Its setup installs Go when it is missing, then downloads the modules and
compiles the tests once, so that the reviewers do not all do it.

## Run it

```bash
git clone https://github.com/rancher/rancher-ai-mcp ../rancher-ai-mcp-review
cd ../rancher-harness
RANCHER_HARNESS_CONFIG=../rancher-ai-mcp-reviewer-harness-config/harness.config.json \
RANCHER_HARNESS_SETTINGS=$PWD/harness.settings.ai-mcp-reviewer.json \
RANCHER_HARNESS_RUNS=$PWD/.runs-ai-mcp-reviewer \
  node src/cli.ts dashboard --port 4853
```

or a run from the command line:
`node src/cli.ts run --config ../rancher-ai-mcp-reviewer-harness-config/harness.config.json --issue https://github.com/rancher/rancher-ai-mcp/pull/<N>`.
Add `--disable rancher tester` to review the code only, without a test Rancher.

In a cluster, install the harness chart with this repository as its configuration:

```bash
node src/cli.ts bundle ../rancher-ai-mcp-reviewer-harness-config --out ~/ai-mcp-reviewer.values.json
helm upgrade --install rancher-harness-ai-mcp-reviewer ./chart/rancher-harness -n rancher-harness-ai-mcp-reviewer --create-namespace -f ~/ai-mcp-reviewer.values.json \
  --set "rbac.namespaces={rancher-harness-ai-mcp-reviewer-test}" --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-mcp-reviewer-test
```

It is standalone: its own namespace, its own test Rancher (in a namespace no other harness release uses) and its own settings.

## Credits

The structure and the review method come from
[rancher-ai-agent-reviewer-harness-config](../rancher-ai-agent-reviewer-harness-config) and
[rancher-dashboard-reviewer-harness-config](../rancher-dashboard-reviewer-harness-config), which credits the
rancher/dashboard skills of [Workbench](https://github.com/marcelofukumoto/workbench) ([`codyrancher/ai-skills`](https://github.com/codyrancher/ai-skills)).
