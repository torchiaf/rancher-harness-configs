# rancher-ai-agent-reviewer

Reviews pull requests of [`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent), the service behind Rancher's AI
assistant: reads the change, talks to the assistant it changes, and writes
one short review.

It never submits the review. It can file it on GitHub as **pending**, for you to read and submit.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

Each question a reviewer asks is a separate agent, so one question does not crowd out the others.

### 1. Read the pull request

| Step | Agent | What it does |
|---|---|---|
| `context` | PR Reader | Reads the pull request, its issues, the earlier comments, the CI results and the related pull requests, and writes the acceptance criteria |

### 2. Review it, one question each

These steps run at the same time:

| Step | Agent | The question |
|---|---|---|
| `acceptance` | Acceptance | Does it do what was asked? Are the earlier review comments really fixed? |
| `bugs` | Bugs | Is it correct: errors, conversations, async code, what users share? |
| `simplify` | Simplicity | Could it be meaningfully simpler, and behave the same? |
| `contracts` | Contracts | What does it break for others: the chat UI, the API, the MCP server, an upgrade? |
| `security` | Security | Is it safe: rights, confirmations, tokens, the chats of other users? |
| `llm` | LLM Behaviour | What does the model receive now: prompts, context size, number of calls? |
| `tests` | Test Coverage | Does each new behaviour have a test that fails without the change? |

Meanwhile, `rancher` (Test Rancher) starts a test Rancher, or reuses it.

### 3. Write the review, and try the change

| Step | Agent | What it does |
|---|---|---|
| `edit` | Review Editor | Merges the findings, drops what does not happen in practice and what `main` already had, and cuts each comment to one or two lines |
| `tester` | Tester | Installs the changed AI agent in the test Rancher, talks to it, and compares it with `main`. Files the bugs it finds, and checks what the review claims |
| `publish` | Review Publisher | Files the review on GitHub as pending. **Off by default** |

## What is filed

- **Only what happens in reality.** Somebody must be able to meet the problem in a real installation. One that is only possible is left out, even when
  a test can reproduce it.
- **The code stays simple.** No comment asks for a complicated change that covers a very rare case, unless somebody can use it for an attack.
- **Problems of some models only** say which models, first. They are marked **Non-blocking**, unless they concern the current OpenAI and Gemini models
  of the product, or Claude on Bedrock.

What was left out, and why, is in the result of the Review Editor (`removed`), and in `review/REVIEW.md`.

## Before you start

You need:

- [Rancher Harness](https://github.com/torchiaf/rancher-harness), with GitHub Copilot CLI or Claude Code;
- a checkout of `rancher/rancher-ai-agent` for the reviews. **Not the one you develop in**: the pull request is checked out there;
- for the test Rancher: Docker on your machine, or privileged pods in a cluster.

## Run it

### On your machine

With this repository next to a checkout of the harness:

```bash
cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-ai-agent-reviewer/harness.config.json" > .env
npm run setup               # agent CLI, model, credentials, checkout
node src/cli.ts prepare     # clones the repository, if you have no checkout
npm start                   # the dashboard, on http://localhost:4848
```

Then click **New run**, and give it the address of the pull request.

Or start it from the command line:

```bash
node src/cli.ts run --issue https://github.com/rancher/rancher-ai-agent/pull/<number> --runner copilot
```

Add `--disable rancher tester` to only review the code, without a test Rancher.

### In a cluster

`harness.settings.json` is the file `npm run setup` writes:

```bash
helm install rancher-harness-ai-agent-reviewer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-harness-ai-agent-reviewer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-ai-agent-reviewer \
  --set "rbac.namespaces={rancher-harness-ai-agent-reviewer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-agent-reviewer-test \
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
| `TEST_RANCHER_IMAGE` | Test Rancher | Which Rancher, e.g. `rancher/rancher:v2.15-head` |
| `AI_AGENT_LLM_PROVIDER`, `AI_AGENT_LLM_MODEL`, `AI_AGENT_LLM_API_KEY`, `AI_AGENT_LLM_URL`, `AI_AGENT_LLM_REGION` | Tester | A real model to also test with. It costs tokens |

### To file the review on GitHub

Turn the Review Publisher on: for one run in **New run**, or for good in its settings.

| Setting | What it is |
|---|---|
| `REVIEW_TOKEN` | The token of the person the review is filed for (classic, `public_repo`). Only they can see and submit it. Empty: `GH_TOKEN` |
| `REVIEW_MEDIA_REPO` | A public repository of yours (`owner/name`), with its issues turned on. The videos of the bugs are uploaded there, in the closed issue *Recordings of reviews*, so that the comments can play them. Empty: no videos |

Without it, every comment is still in the run, with its file and line: in the result of the Review Editor, and in `review/REVIEW.md`.

## Good to know

### How the AI agent is tested

As the end-to-end CI of the repository does, without building the image:

| Part | What runs |
|---|---|
| AI agent | the code and the chart of the pull request, on the published `head` image. A change of `package/Dockerfile` is reviewed, not run |
| MCP server | the version the chart installs, or another one when the two change together |
| Model | [`llm-mock`](https://github.com/rancher-sandbox/rancher-ai-llm-mock), whose answers the Tester decides. A real one too, when you set it |
| UI | its released version |

### Videos of the bugs

On your machine, the videos need a Chrome with remote debugging:

```bash
google-chrome --headless=new --remote-debugging-port=9222
```

and `BROWSER_CDP_URL=http://127.0.0.1:9222` in the `.env` of the harness. In a cluster, the chart brings its own browser.

### Talking to an AI agent by hand

`tools/ai-agent-chat.ts` works with any Rancher that has the AI agent:

```bash
export TEST_RANCHER_API=https://<rancher> TEST_USERNAME=admin TEST_PASSWORD=<password>
node tools/ai-agent-chat.ts send "List the pods in the default namespace" "Which one restarted most?"
```

### Checking the review itself

Give it the address of a commit of the pull request, `…/pull/<number>/commits/<sha>`: it is reviewed as it was then, with the discussion of that
moment. So you can check that the review finds what a person found later. Such a review is never filed.

## Files

```text
harness.config.json          the pipeline: steps, limits, runners, run input, checkout
agents/<name>/               each agent: SKILL.md and agent.json
mcp/mcp.json                 the MCP servers: Playwright
tools/deploy-ai-agent.sh     runs a checkout of rancher-ai-agent in the test Rancher
tools/ai-agent-chat.ts       talks to the AI agent as the UI does, and controls the answers of llm-mock
```

## Credits

The structure and the review method come from [rancher-dashboard-reviewer](../rancher-dashboard-reviewer), which credits
the rancher/dashboard skills of [Workbench](https://github.com/marcelofukumoto/workbench)
([`codyrancher/ai-skills`](https://github.com/codyrancher/ai-skills)).
