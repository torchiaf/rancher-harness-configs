# rancher-ai-ui-implementer

Implements GitHub issues of the Rancher AI UI extension ([`rancher/rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui)): from the
issue to a tested, **draft** pull request.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it.

## How it works

```text
issue ─┬─► design ─► components ─┬─► implement ─► review ─► test ─┬─► publish
jira  ─┘                         │       ▲                  │ ▲   ├─► deploy
                                 │       └── what to fix ───┘ │   └─► propose
                                 └─► rancher ─────────────────┘
```

| Step | Agent | What it does |
|---|---|---|
| `issue` | Issue Analyst | Reads the issue and what it links, and writes the acceptance criteria. Stops the run when it cannot read them |
| `jira` | Jira Analyst | Reads the Jira ticket. **A mock for now** |
| `design` | Figma Designer | Reads the Figma designs, and maps them to Rancher components, colours and texts |
| `components` | Storybook Scout | Finds components to reuse, in the Rancher Storybook and in `rancher-ai-ui` |
| `rancher` | Rancher+Liz | Starts a test Rancher with the AI agent, or reuses it |
| `implement` | Implementer | Writes the change, with its Jest and Cypress tests |
| `review` | Code Reviewer | Reads the change with fresh eyes, and reports only problems a user can meet |
| `test` | Tester | Runs all the tests, tries the change in a browser, and records it |
| `publish` | Publisher | Pushes the branch to your fork, and opens the draft pull request with the videos |
| `deploy` | Deployer | Deploys a preview of the change. **Off by default** |
| `propose` | Shell Proposer | Asks the [Shell Adapter harness](../rancher-shell-adapter) for what the Rancher shell is missing |

### The loop

What the review and the tests find goes back to the Implementer, up to 3 times. The last three steps start once everything passes.

### Without tests

Turn `test` off, or ask for no tests in the prompt. The draft pull request is still opened, with a **Not tested** warning at the top.

### Existing pull requests

When the issue already has an open pull request, the run continues it: new commits go to its branch.

To only review and test that pull request as it is, turn `implement` off.

### Turning steps off

Any step can be turned off: for one run in **New run**, or for good in the settings of its agent (`<AGENT>_ENABLED=false`, e.g. `TESTER_ENABLED`).
Some steps are useless without another one, and turn off with it:

| When this is off | These are off too |
|---|---|
| `test` | `rancher` |
| `implement` | `publish`, `deploy` |

## Before you start

You need:

- [Rancher Harness](https://github.com/torchiaf/rancher-harness), with GitHub Copilot CLI or Claude Code;
- a fork of `rancher/rancher-ai-ui`;
- a Figma token;
- for the test Rancher: Docker on your machine, or privileged pods in a cluster.

## Run it

### On your machine

With this repository next to a checkout of the harness:

```bash
cd rancher-harness && npm install
echo "RANCHER_HARNESS_CONFIG=$PWD/../rancher-harness-configs/rancher-ai-ui-implementer/harness.config.json" > .env
npm run setup               # agent CLI, model, credentials, checkout
node src/cli.ts prepare     # clones the repository, if you have no checkout
npm start                   # the dashboard, on http://localhost:4848
```

Then click **New run**, and fill in:

| Field | What to give |
|---|---|
| GitHub issue | required |
| Figma links | in addition to those in the issue |
| Jira ticket | for the Jira Analyst |

Or start it from the command line:

```bash
node src/cli.ts run --issue <url> --input designLinks=<figma url> --runner copilot
```

### In a cluster

`harness.settings.json` is the file `npm run setup` writes:

```bash
helm install rancher-ai-ui-implementer oci://ghcr.io/torchiaf/charts/rancher-harness \
  --version <x.y.z> -n rancher-ai-ui-implementer --create-namespace \
  --set fullnameOverride=rancher-ai-ui-implementer \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs \
  --set config.git.path=rancher-ai-ui-implementer \
  --set "rbac.namespaces={rancher-ai-ui-implementer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-ai-ui-implementer-test \
  --set-file settingsFile=./harness.settings.json
```

- **The dashboard** opens through Rancher. The install notes print its address.
- **The test Rancher** runs in the namespace of `rbac.namespaces`, which the chart creates.
- **To update the pipeline**, run `helm upgrade` with `--reuse-values`, and `--force-conflicts` with Helm 4. The harness restarts when no run is
  executing.

## Settings

Set them on the **Agents** page of the dashboard, or with `npm run settings -- set env.<KEY> <value>`.

### Required

| Setting | Used by | What it is |
|---|---|---|
| `PUSH_REPO` | Publisher | Your fork of `rancher/rancher-ai-ui`: `owner/repo`, or its URL |
| `FIGMA_TOKEN` | Figma Designer | A Figma personal access token, with the scope *File content: read*, of an account that can open the designs |
| `TEST_USERNAME`, `TEST_PASSWORD` | Rancher+Liz, Tester | The admin login of the test Rancher |

### Optional

| Setting | Used by | What it is |
|---|---|---|
| `GH_TOKEN` | Copilot, `gh` | A GitHub token with the permission *Copilot Requests*, that can read the public repositories of the rancher organization. Empty: the `copilot` and `gh` logins |
| `PUSH_TOKEN` | Publisher | A token that can push to the fork and open pull requests (classic, `public_repo`). Empty: the `gh` login |
| `TEST_RANCHER_NAMESPACE` | Rancher+Liz | In a cluster: where the test Rancher runs. Default: `rancher-harness-test` |
| `API`, `TEST_BASE_URL` | Tester | Your own Rancher and UI to test with: see [below](#testing-with-your-own-rancher) |
| `GITHUB_TOKEN` | Issue Analyst, Implementer | For the GitHub MCP server. Not needed with Copilot |
| `SHELL_ADAPTER_HARNESS_URL` | Shell Proposer | The address of the Shell Adapter harness, without `/mcp`. Default: `http://localhost:4850` |

### For previews

Turn the Deployer on first.

| Setting | What it is |
|---|---|
| `DEPLOY_RANCHER_URL` | Required. The Rancher whose `local` cluster runs the preview, e.g. `https://127.0.0.1.sslip.io` |
| `DEPLOY_KUBECONFIG` | The kubeconfig of that cluster. Empty: the current cluster of `kubectl` |
| `DEPLOY_KUBE_SERVER` | Another address for that cluster, when the harness runs in one and cannot reach the one of the kubeconfig, e.g. `https://rancher.cattle-system.svc/k8s/clusters/local` |
| `DEPLOY_NAMESPACE` | Where the previews run. Default: `rancher-harness-preview` |

## Good to know

### Videos in the pull request

The Tester records each thing a user can see. For the videos to be attached to the pull request:

- the owner of `PUSH_TOKEN` needs push access to `rancher/rancher-ai-ui`;
- `gh` needs the option `--attach` (2.108 has it).

Without them, the pull request has no video.

On your machine, recording also needs a Chrome with remote debugging:

```bash
google-chrome --headless=new --remote-debugging-port=9222
```

and `BROWSER_CDP_URL=http://127.0.0.1:9222` in the `.env` of the harness. In a cluster, the chart brings its own browser.

### How the change is tested

- **As the CI of `rancher-ai-ui` does**: the built extension is loaded in the test Rancher, and Cypress opens that Rancher.
- **With a fake model**: the AI agent uses [`llm-mock`](https://github.com/rancher-sandbox/rancher-ai-llm-mock), so the tests decide its answers.
- **Fast checks first**: when lint, translations or Jest fail, the test Rancher is not used.
- **In a limited time**: about 15 minutes, then 8 for each later iteration. The report says what was left out.

### Testing with your own Rancher

Turn `rancher` off, and set `API` (e.g. `https://127.0.0.1.sslip.io`) and `TEST_BASE_URL` (e.g. `https://localhost:8005`). The Tester starts `yarn dev`
on that port: keep it free.

### The first run is slower

The published Storybook has no MCP server, so the Storybook Scout runs its own: the first run installs `rancher/dashboard`, which takes several
minutes. Later runs reuse it.

### Called by another harness

[rancher-ai-assistant-implementer](../rancher-ai-assistant-implementer) starts runs here. It uses two inputs that are not in **New run**:

| Input | What it does |
|---|---|
| `brief` | Hands over the analysis of the issue. Turn `issue` off with it |
| `pullRequest` | `n/a`: push the branch, and open no pull request |

With no pull request to attach them to, the videos are uploaded to your fork, in the closed issue *Recordings of changes*. Keep it: the pull requests play the videos from there. Turn on the issues of the fork
(**Settings → General → Features**): GitHub turns them off in a new fork.

### Without the harness

The same steps can run as one agent, in the chat of Copilot CLI or Claude Code, without limits, parallel steps or dashboard. From the harness:

```bash
node src/cli.ts install --target <your checkout of rancher-ai-ui>
```

Then pick the `rancher-ai-ui` agent (`/agent` in Copilot CLI, `/agents` in Claude Code), and give it an issue.

## Files

```text
harness.config.json                   the pipeline: steps, loop, limits, runners, run inputs, checkout
agents/<name>/                        each agent: SKILL.md and agent.json
mcp/mcp.json                          the MCP servers: GitHub, Playwright, the Shell Adapter harness
orchestrator/rancher-ai-ui.agent.md   the same pipeline as one agent
test/                                 the tests of the tools: node --test 'test/*.test.ts'
tools/deploy-ai-agent.sh              installs the AI agent in the test Rancher
tools/deploy-preview.sh               deploys a preview
tools/storybook-mcp.ts                runs the Rancher Storybook and its MCP server
tools/storybook.ts                    searches the published Storybook, when that one does not start
```
