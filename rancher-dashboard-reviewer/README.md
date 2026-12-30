# rancher-dashboard-reviewer

Reviews pull requests of [`rancher/dashboard`](https://github.com/rancher/dashboard): reads the change, tries it in a browser, and writes
one short review.

It never submits the review. It can file it on GitHub as **pending**, for you to read and submit.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

Each question a reviewer asks is a separate agent, so one question does not crowd out the others.

### 1. Read the pull request

| Step | Agent | What it does |
|---|---|---|
| `context` | PR Reader | Reads the pull request, its issue and the earlier comments, and writes the acceptance criteria before anyone judges the code |

### 2. Review it, one question each

These steps run at the same time:

| Step | Agent | The question |
|---|---|---|
| `acceptance` | Acceptance | Does it do what was asked? Are the earlier review comments really fixed? |
| `bugs` | Bugs | Is it correct, safe and fast enough? |
| `simplify` | Simplicity | Could it be meaningfully simpler, and behave the same? |
| `side-effects` | Side Effects | What does it break for others: shared code, styles, the `@rancher/shell` API? |
| `component-reuse` | Component Reuse | Does a component for this already exist? |
| `tests` | Test Coverage | Does each new behaviour have a test that fails without the change? |

Meanwhile, `rancher` (Test Rancher) starts a test Rancher, or reuses it.

### 3. Write the review, and try the change

| Step | Agent | What it does |
|---|---|---|
| `edit` | Review Editor | Merges the findings, drops what `master` already had, and cuts each comment to one or two lines |
| `ui` | UI Tester | Runs the changed dashboard with the test Rancher, uses it in a browser, and files each bug with a video. Also checks what the review claims |
| `publish` | Review Publisher | Files the review on GitHub as pending. **Off by default** |

A pull request that changes no code (only dependencies, CI or documents) gets the `bugs` review only, and `side-effects` for the CI.

## What is filed

- **Short comments**: one or two lines, on the line they are about, with no suggested fix.
- **Only what the pull request adds**: what `master` already had is left out.
- **Only what was checked**: a claim about the UI that the UI Tester cannot reproduce is held back.
- **No repetition**: an earlier comment is raised again only when it was marked as fixed, and is not.

What was left out, and why, is in the result of the Review Editor.

## Before you start

You need:

- [Rancher Harness](https://github.com/torchiaf/rancher-harness), with GitHub Copilot CLI or Claude Code;
- a checkout of `rancher/dashboard` for the reviews. **Not the one you develop in**: the pull request is checked out there;
- for the test Rancher: Docker on your machine, or privileged pods in a cluster.

## Run it

### On your machine

With this repository next to a checkout of the harness:

```bash
cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-dashboard-reviewer/harness.config.json" > .env
npm run setup               # agent CLI, model, credentials, checkout
node src/cli.ts prepare     # clones the repository, if you have no checkout
npm start                   # the dashboard, on http://localhost:4848
```

Then click **New run**, and give it the address of the pull request.

Or start it from the command line:

```bash
node src/cli.ts run --issue https://github.com/rancher/dashboard/pull/<number> --runner copilot
```

Add `--disable rancher ui` to only review the code, without a test Rancher.

### In a cluster

`harness.settings.json` is the file `npm run setup` writes:

```bash
helm install rancher-dashboard-reviewer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-dashboard-reviewer --create-namespace \
  --set fullnameOverride=rancher-dashboard-reviewer \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-dashboard-reviewer \
  --set "rbac.namespaces={rancher-dashboard-reviewer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-dashboard-reviewer-test \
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
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, UI Tester | The admin login of the test Rancher |

### Optional

| Setting | Used by | What it is |
|---|---|---|
| `GH_TOKEN` | Copilot, `gh` | A GitHub token with the permission *Copilot Requests*, that can read the public repositories of the rancher organization. Empty: the `copilot` and `gh` logins |
| `TEST_RANCHER_NAMESPACE` | Test Rancher | In a cluster: where the test Rancher runs. No other harness may use it |

### To file the review on GitHub

Turn the Review Publisher on: for one run in **New run**, or for good in its settings.

| Setting | What it is |
|---|---|
| `REVIEW_TOKEN` | The token of the person the review is filed for (classic, `public_repo`). Only they can see and submit it. Empty: `GH_TOKEN` |
| `REVIEW_MEDIA_REPO` | A public repository of yours (`owner/name`), with its issues turned on. The videos of the bugs are uploaded there, in the closed issue *Recordings of reviews*, so that the comments can play them. Empty: no videos |

Without it, every comment is still in the run, with its file and line: in the result of the Review Editor, and in `review/REVIEW.md`.

## Good to know

### Videos of the bugs

On your machine, the videos need a Chrome with remote debugging:

```bash
google-chrome --headless=new --remote-debugging-port=9222
```

and `BROWSER_CDP_URL=http://127.0.0.1:9222` in the `.env` of the harness. In a cluster, the chart brings its own browser.

### Checking the review itself

Give it the address of a commit of the pull request, `…/pull/<number>/commits/<sha>`: it is reviewed as it was then, with the discussion of that
moment. So you can check that the review finds what a person found later. Such a review is never filed.

## Files

```text
harness.config.json          the pipeline: steps, limits, runners, run input, checkout
agents/<name>/               each agent: SKILL.md and agent.json
mcp/mcp.json                 the MCP servers: Playwright
```

## Credits

The review method comes from the rancher/dashboard skills of [Workbench](https://github.com/marcelofukumoto/workbench)
([`codyrancher/ai-skills`](https://github.com/codyrancher/ai-skills)), SUSE Hack Week 2026: one pass per question, criteria
written before the code is judged, tests proven by reverting the change, short comments. The skills are rewritten for Rancher Harness.
