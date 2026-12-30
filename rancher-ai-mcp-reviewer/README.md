# rancher-ai-mcp-reviewer

Reviews pull requests of [`rancher/rancher-ai-mcp`](https://github.com/rancher/rancher-ai-mcp), the MCP server whose tools
Rancher's AI assistant uses: reads the change, calls the tools it changes on a real Rancher, and writes
one short review.

It never submits the review. It can file it on GitHub as **pending**, for you to read and submit.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

Each question a reviewer asks is a separate agent, so one question does not crowd out the others.

### 1. Read the pull request

| Step | Agent | What it does |
|---|---|---|
| `context` | PR Reader | Reads the pull request, its issues, the earlier comments, the CI results and the related pull requests, lists the tools it changes, and writes the acceptance criteria |

### 2. Review it, one question each

These steps run at the same time:

| Step | Agent | The question |
|---|---|---|
| `acceptance` | Acceptance | Does it do what was asked? Are the earlier review comments really fixed? |
| `bugs` | Bugs | Is it correct: errors, patches, plans, long lists, names? |
| `simplify` | Simplicity | Could it be meaningfully simpler, and behave the same? Is each tool needed? |
| `rancher-api` | Rancher API | Is what the code assumes about Rancher true, in its source? |
| `tools` | Tool Design | Would the model pick this tool, use it well and understand its answer? How many tokens does it cost? |
| `contracts` | Contracts | What does it break for others: the confirmation the user sees, the AI agent, the UI, the chart? |
| `security` | Security | Is it safe: whose rights are used, what is handed to the model, what runs on a node? |
| `tests` | Test Coverage | Does each new behaviour have a test that fails without the change? |

Meanwhile, `rancher` (Test Rancher) starts a test Rancher, or reuses it.

### 3. Write the review, and try the change

| Step | Agent | What it does |
|---|---|---|
| `edit` | Review Editor | Merges the findings, drops what does not happen in practice, what is not proven and what `main` already had, and cuts each comment to one or two lines |
| `tester` | Tester | Runs the changed server with the test Rancher and calls its tools, as an admin and as a standard user. Files the bugs it finds, and checks what the review claims |
| `publish` | Review Publisher | Files the review on GitHub as pending. **Off by default** |

## What is filed

- **Only what happens in reality.** Somebody must be able to meet the problem in a real installation. One that is only possible is left out, even when
  a test can reproduce it.
- **Claims about Rancher come with their proof**: a line of its source, or the answer of a real Rancher.
- **The code stays simple.** No comment asks for a complicated change that covers a very rare case, unless somebody can use it for an attack.
- **Problems of some models only** say which models, first. They are marked **Non-blocking**, unless they concern the current OpenAI and Gemini models
  of the product, or Claude on Bedrock.

What was left out, and why, is in the result of the Review Editor (`removed`), and in `review/REVIEW.md`.

## Before you start

You need:

- [Rancher Harness](https://github.com/torchiaf/rancher-harness), with GitHub Copilot CLI or Claude Code;
- a checkout of `rancher/rancher-ai-mcp` for the reviews. **Not the one you develop in**: the pull request is checked out there;
- for the test Rancher: Docker on your machine, or privileged pods in a cluster.

## Run it

### On your machine

With this repository next to a checkout of the harness:

```bash
cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-ai-mcp-reviewer/harness.config.json" > .env
npm run setup               # agent CLI, model, credentials, checkout
node src/cli.ts prepare     # clones the repository, if you have no checkout
npm start                   # the dashboard, on http://localhost:4848
```

Then click **New run**, and give it the address of the pull request.

Or start it from the command line:

```bash
node src/cli.ts run --issue https://github.com/rancher/rancher-ai-mcp/pull/<number> --runner copilot
```

Add `--disable rancher tester` to only review the code, without a test Rancher.

### In a cluster

`harness.settings.json` is the file `npm run setup` writes:

```bash
helm install rancher-harness-ai-mcp-reviewer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-harness-ai-mcp-reviewer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-ai-mcp-reviewer \
  --set "rbac.namespaces={rancher-harness-ai-mcp-reviewer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-mcp-reviewer-test \
  --set-file settingsFile=./harness.settings.json
```

The test Rancher runs in the namespace of `rbac.namespaces`, which the chart creates. Where one or two Ranchers already run, allow more inotify
instances on the node, or it does not start ("too many open files" in its log):

```bash
sysctl -w fs.inotify.max_user_instances=512     # in /etc/sysctl.d/ to keep it
```

## Settings

Set them on the **Agents** page of the dashboard, or with `npm run settings -- set env.<KEY> <value>`.

### Required

| Setting | Used by | What it is |
|---|---|---|
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, Tester | The admin login of the test Rancher |

### Optional

| Setting | Used by | What it is |
|---|---|---|
| `GH_TOKEN` | Copilot, `gh` | A GitHub token with the permission *Copilot Requests*, that can read the public repositories of the rancher organization. Empty: the `copilot` and `gh` logins |
| `TEST_RANCHER_NAMESPACE` | Test Rancher | In a cluster: where the test Rancher runs. No other harness may use it |
| `TEST_RANCHER_IMAGE` | Test Rancher | Which Rancher, e.g. `rancher/rancher:v2.16-head` |

### To file the review on GitHub

Turn the Review Publisher on: for one run in **New run**, or for good in its settings.

| Setting | What it is |
|---|---|
| `REVIEW_TOKEN` | The token of the person the review is filed for (classic, `public_repo`). Only they can see and submit it. Empty: `GH_TOKEN` |

Without it, every comment is still in the run, with its file and line: in the result of the Review Editor, and in `review/REVIEW.md`.

## Good to know

### How the tools are tested

The CI of the repository never calls a tool on a Rancher. The Tester does: it starts the server of the pull request, calls its tools with the token
of a user, and compares the answers with `kubectl`.

Not covered:

- the assistant itself: which tool a real model picks, how the confirmation looks in the chat;
- other clusters: the test Rancher only has `local`. What cannot be imitated there is reported as not tested.

### Using the tools by hand

From a checkout of `rancher-ai-mcp`:

```bash
# the tools as the model gets them, their size, what looks wrong: no Rancher needed
node <this folder>/tools/mcp-tools.ts list

# only what differs from another checkout
node <this folder>/tools/mcp-tools.ts list --against ../main

# call one
export TEST_RANCHER_API=https://<rancher> TEST_USERNAME=admin TEST_PASSWORD=<password>
node <this folder>/tools/mcp-tools.ts call createProjectPlan '{"cluster":"local","name":"web"}'
```

### Checking the review itself

Give it the address of a commit of the pull request, `…/pull/<number>/commits/<sha>`: it is reviewed as it was then, with the discussion of that
moment. So you can check that the review finds what a person found later. Such a review is never filed.

## Files

```text
harness.config.json          the pipeline: steps, limits, runners, run input, checkout
agents/<name>/               each agent: SKILL.md and agent.json
mcp/mcp.json                 no MCP servers: the tools start the one under review
tools/mcp-tools.ts           runs the server of a checkout, and uses its tools as the AI agent does
tools/rancher-sources.sh     gets the sources a claim about Rancher is checked against
```

## Credits

The structure and the review method come from [rancher-ai-agent-reviewer](../rancher-ai-agent-reviewer) and
[rancher-dashboard-reviewer](../rancher-dashboard-reviewer), which credits the rancher/dashboard skills of [Workbench](https://github.com/marcelofukumoto/workbench)
([`codyrancher/ai-skills`](https://github.com/codyrancher/ai-skills)).
