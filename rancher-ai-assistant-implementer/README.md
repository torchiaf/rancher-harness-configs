# rancher-ai-assistant-implementer

An AI pipeline that implements issues of Rancher's AI assistant that need **both** its chat UI
([`rancher/rancher-ai-ui`](https://github.com/rancher/rancher-ai-ui)) and its AI agent
([`rancher/rancher-ai-agent`](https://github.com/rancher/rancher-ai-agent)). It does not write the code itself: it agrees on
what the two sides say to each other, has each side written by the harness that is made for it, at the same time, then
tests both changes together in one Rancher and opens the two **draft** pull requests, linked to each other.

It is a configuration for [Rancher Harness](https://github.com/torchiaf/rancher-harness), which runs it. It needs two more
harnesses: [rancher-ai-ui-implementer](../rancher-ai-ui-implementer) and
[rancher-ai-agent-implementer](../rancher-ai-agent-implementer).

## Pipeline

```text
                ┌─► ui    (another harness) ─┐
issue ─► plan ──┤                            ├─► rancher ─► test ─► pull-requests
          ▲     └─► agent (another harness) ─┘               │
          └──────────── what does not work together ─────────┘
```

| Step | Agent | What it does |
|---|---|---|
| `issue` | Issues Analyst | Reads the UI and the AI agent tickets together, with what they link. One list of criteria, as a user sees them, each with the side that has to change. **Stops the run** when there is nothing to do. |
| `plan` | Coordinator | Writes the **contract**: every message the two sides exchange for this change, with exact examples, and what happens when only one of them is updated. Then a brief for each side, with its own part only. |
| `ui` | Rancher AI UI Implementer | Starts a run of the UI harness with that brief, follows it, brings back the tested branch. |
| `agent` | Rancher AI Agent Implementer | The same with the AI agent harness, in parallel. |
| `rancher` | Test Rancher | Creates a Rancher, or reuses it when it is up. |
| `test` | Tester | Installs both branches in it and uses the assistant in the browser: what needs both sides, then each change with the released other side. Says **which side** is wrong. It has about 25 minutes, and 12 for a later iteration, which tries only what failed and what changed; what it left out is in its report. |
| `pull-requests` | Pull Requests | Pushes no code: `ui` and `agent` pushed their branches, and opened nothing. Once the two work together, opens the two draft pull requests, or updates the ones that are already open, each with a link to the other, which one to release first, how they were tested together and the videos of the test. |

When only one side is needed, the other one is skipped – and the harness of that side alone would do.

### On top of existing pull requests

An open pull request of the issue is continued: its side pushes new commits to its branch. To leave it as it is, turn that side
off in the *Agents* list of **New run** (`enabled` in the API):

| Turned on | What the run does |
|---|---|
| both sides | writes both |
| `agent` only | writes the AI agent, to fit the UI of the open pull request – or the UI's main, when there is none |
| `ui` only | the same, the other way round |
| none | writes no code: tests the latest commits of the two open pull requests together |

A side that is turned off is not looked at on its own: its pull request is only tried in the joint test. To have it reviewed and
tested by its harness too, with no new code, leave the side on and turn off its *Implementer*: **Agents** page, the settings of
that side, *Its agents* (`UI_IMPLEMENTER_STEPS`, `AI_AGENT_IMPLEMENTER_STEPS`).

Name the pull requests in the prompt of the run when there are several. What does not work in a side that writes no code ends the run,
with what was found: nobody changes that code. At the end the pull requests are linked, with how they were tested; turn `pull-requests`
off too to leave them untouched.

## How the two sides stay in step

- **The issue is analysed once.** The runs of the two harnesses start with their own analysis turned off, unless you turn it on,
  and get this one as their `brief` input. The steps that know their repository – the design of the AI agent's change, the Figma
  designs and the components of the UI – still run there.
- **The contract comes before the code.** Both sides get the same file, byte for byte, and build their tests on its examples. Neither
  can change it: one that cannot follow it stops and says why, and the Coordinator writes the next version.
- **They can ask each other**, when the run's Interrupt Mode is *Agents* or *All*. The install below makes *Agents* the default. A question
  of one side is answered from the contract, else by the run of the other side, which goes on with its work meanwhile; with *All*, else by you. An
  answer explains the contract and never changes it: that is for the Coordinator, before the next round. Each question to the other
  side starts one more agent there.
- **They share nothing else.** Two repositories, two harnesses, each with its own checkout and its own test Rancher: there is no file
  or environment the two could overwrite for each other.
- **This one works inside no repository** (no `checkout`): the Tester clones the changed ones, each in a folder of its own, in
  the run's folder.
- **They meet in the joint test.** What does not work goes back to the Coordinator, which decides from the contract which side has
  to change. Only that one runs again, on top of its branch; the other is kept. Up to 3 times.
- **No pull request before both work.** The two harnesses only push their branches to your forks (`pullRequest: n/a`). An existing pull
  request that is continued gets the new commits earlier.

## Run it

It runs in a cluster, where each harness has its own test Rancher. Install the three of them, each in its namespace:

| Harness | Needs |
|---|---|
| [rancher-ai-ui-implementer](../rancher-ai-ui-implementer) | its fork (`PUSH_REPO`), `PUSH_TOKEN` |
| [rancher-ai-agent-implementer](../rancher-ai-agent-implementer) | its own fork, `PUSH_TOKEN` |
| this one | the settings below |

```bash
helm install rancher-harness-ai-assistant-implementer oci://ghcr.io/torchiaf/charts/rancher-harness --version <x.y.z> \
  -n rancher-harness-ai-assistant-implementer --create-namespace \
  --set config.git.url=https://github.com/torchiaf/rancher-harness-configs --set config.git.path=rancher-ai-assistant-implementer \
  --set "rbac.namespaces={rancher-harness-ai-assistant-implementer-test}" \
  --set settings.env.TEST_RANCHER_NAMESPACE=rancher-harness-ai-assistant-implementer-test \
  --set settings.env.UI_IMPLEMENTER_URL=http://<ui release>.<its namespace>.svc.cluster.local \
  --set settings.env.AI_AGENT_IMPLEMENTER_URL=http://<ai agent release>.<its namespace>.svc.cluster.local \
  --set-string settings.initial.interruptMode=agents \
  --set-file settingsFile=./harness.settings.json
```

Then **New run**, with the main issue and, if it has one, its ticket in the other repository. A run takes hours: each side is a
whole run of its own. The dashboards of the two harnesses show theirs as they go.

- **Install or update the three together**: before it starts a run on one of the other two, this one checks the name of the
  configuration that runs there. To let them ask each other, all three must be later than 2.0.1.
- **Resources**: up to three test Ranchers (about 3 GB of memory each) on top of the three harnesses. The node must allow enough inotify
  instances: `sysctl -w fs.inotify.max_user_instances=512`.
- **Cancelling a run here cancels the two it started** (harness 1.4.1 or later). When it fails because of one side, the other one goes
  on, and a rerun picks it up.
- **Locally** the three harnesses would share one test Rancher (a single Docker container), and the two sides would replace
  each other's AI agent in it. Run them one after the other, or in a cluster.

## Settings

| Setting | Used by | |
|---|---|---|
| `UI_IMPLEMENTER_URL` | Rancher AI UI Implementer | Required: base URL of the harness with `rancher-ai-ui-implementer`. In a cluster, its Service. |
| `AI_AGENT_IMPLEMENTER_URL` | Rancher AI Agent Implementer | Required: the same for `rancher-ai-agent-implementer`. |
| `UI_IMPLEMENTER_STEPS`, `AI_AGENT_IMPLEMENTER_STEPS` | Rancher AI UI Implementer, Rancher AI Agent Implementer | Optional: which agents of that harness run, over its own settings. A list to choose from on the **Agents** page; elsewhere `<step>=on` or `<step>=off`, separated by commas, e.g. `components=on, deploy=off`. Every agent can be chosen, the built-in `memory` too; `issue` and `jira` are off unless you turn them on, because the analysis is done here. `implement=off`: that harness writes nothing, and reviews and tests the open pull request as it is. `test=off`: its branch is pushed untested, and tried in the joint test only. `publish=off`: what it writes is not pushed, so the run stops before the joint test. |
| `GH_TOKEN` | Copilot runner, `gh` | Must be able to read the public repositories of the rancher organization. |
| `PUSH_TOKEN` | Pull Requests | Opens and edits the pull requests: a token of the owner of the forks (classic, `public_repo`). Empty: the existing `gh` login. To attach the video of the change, its owner needs push access to both repositories, and `gh` the option `--attach` (2.108 has it): without them, the pull request has no video. |
| `TEST_USERNAME`, `TEST_PASSWORD` | Test Rancher, Tester | Required: the admin login the test Rancher gets. |
| `TEST_RANCHER_NAMESPACE`, `TEST_RANCHER_IMAGE` | Test Rancher | In a cluster, the namespace it runs in; which Rancher (e.g. `rancher/rancher:v2.15-head`). |
| `AI_AGENT_LLM_PROVIDER`, `_MODEL`, `_API_KEY`, `_URL`, `_REGION` | Tester | Optional: a real model to also test with. It costs tokens. |

## Files

```text
harness.config.json              steps, loop, limits, runners, run inputs
agents/<name>/                   each agent (SKILL.md + agent.json)
tools/harness-run.ts             starts a run of another harness, follows it, continues earlier work
tools/deploy-ui-extension.sh     builds a checkout of the UI and loads it into the test Rancher
tools/deploy-ai-agent.sh         runs a checkout of the AI agent in it, with llm-mock as its model
tools/ai-agent-chat.ts           talks to it as the UI does – one conversation, or a file of them – and controls llm-mock's answers
mcp/mcp.json                     MCP servers: Playwright (headless; the browser sidecar's Chrome in a cluster)
```
