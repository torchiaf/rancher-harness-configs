---
name: contract-review
description: Follows everything a rancher/rancher-ai-mcp pull request changes that something else relies on – the plan and the confirmation, the shape of the answers, tool names, read-only mode, flags and environment, local MCP clients, the chart that installs the server – to its other side, and files what breaks there. Use when asked what else a pull request could break.
---

# Contract review

The other reviews ask whether the change does what it means to; this one asks what else it does. The bug here is
rarely in the diff's own lines: it is in the agent that calls the tool, in the confirmation the user sees, or in the
chart that starts the server. Scope `dependency-only`: only what `tools.txt` in the review folder shows as changed.
`docs-only`: `skipped`. `ci-only`: what the workflow change does to other jobs and releases.

`bash <rancher-sources.sh>` prints the folders of the other sides: `AGENT` (rancher-ai-agent, main) and `UI` (rancher-ai-ui,
main). Read them there; do not trust a description of them, this one included.

## 1. A tool that writes asks first

`node <mcp-tools.ts> list --against <run directory>/worktrees/base --agent <AGENT>` checks the first two; the rest is in the code.

- **The user is asked.** The agent asks for confirmation only for a tool marked `requiresHumanValidation: true` in its
  `_meta`, or listed in `humanValidationTools` of its built-in configurations (`app/services/agent/loader.py`). Neither: the
  model changes a cluster on its own. A related pull request of the agent may add it – look, and say what happens
  until it is released.
- **There is a plan.** The agent calls `<tool>Plan` with the same arguments: same parameters, same validation.
- **The plan is one the agent and the UI understand**: a list of `{ type, payload, resource, detail? }`, or `{ "type":
  "no_changes", "message" }`, or a failed call (`human_validation.py`: `_should_interrupt`, `_build_interrupt_ui_tools`). For an
  update, the UI tells the user each operation of `payload.patch` (a JSON patch), and shows the difference between
  `payload.original` and `payload.patched` – any other shape is a confirmation that says nothing (`Confirmation.vue` in the
  UI). Go's `[]byte` in an `any` becomes base64. `type` other than the known ones, a list with nothing in it, a second
  resource nobody displays: follow each to what the user sees.
- **The plan tells the whole truth**: everything the tool will change is in it, side effects on others too (`detail`).
- **It is not there in read-only mode** – and a tool that only reads is. A tool that "only investigates" but creates a
  job writes.

## 2. What else relies on it

- **Tool names and parameters**: the agent's prompts and configurations name tools (`grep -rn "<tool>" <AGENT>/app <UI>/pkg`),
  administrators' own agents list them, and a stored conversation repeats old calls. A renamed tool or a new required
  parameter breaks them.
- **The answer**: `{ "llm": …, "uiContext": [ … ] }`. The UI builds links from `uiContext` (`type`, `namespace`, `name`,
  `kind`, `cluster`); the agent hands on `llm`. A change in `pkg/response` changes every tool: count who calls it.
- **Kinds** in `pkg/converter`: a key that takes over another group's kind changes what the generic tools fetch.
- **Shared code** (`pkg/client`, `pkg/utils`): every other tool that uses it, on the cases it did not have before.
- **How it is started**: flags, environment variables and what the server needs in the cluster (a role, a setting, an
  image such as `TOOLBOX_IMAGE`) come from the agent's chart (`<AGENT>/chart/agent/templates/mcp-*.yaml`, `rbac/`). A new
  one that the chart does not give must keep today's behaviour.
- **Local clients** (`--stdio`): no `uiContext`, no confirmation of ours, one token for everything; nothing but the
  protocol on stdout.
- **The documents that are contracts**: `README.md` and `CONTRIBUTING.md` where they describe it otherwise – one finding for
  all of them. `TOOLS.md` is generated, and the CI fails when it is old: say it only when the CI did not run.

## 3. What is a finding

A consequence is a finding when you traced it to a concrete reader whose behaviour changes – "this might affect the
UI" is not one. Versions are mixed in the field: the agent and this server are released together, the UI on its own.

## Findings

Only real problems: a bug, a correctness or security issue, a performance or token-cost problem, a broken contract, or
guidance that materially changes the design. Never style, naming, formatting, what the linter catches, or "could also
be written as". Do not look for something to file: most pull requests have little, and an empty list is a good result.

- **It happens in reality.** Name who meets it, asking what, in an installation people run. Not findings: what "could"
  or "might" happen; an argument no model sends; two people changing the same thing in the same instant; a state
  reached only by calling the code by hand. Making it fail in a test proves it is possible, not that it happens.
- **The code stays simple.** This code must be easy to read and to manage, and that is worth more than covering a very
  rare case. When handling the case would take more code than the case deserves – another state, flag, layer or
  special branch – do not file it. Never ask for complexity.
- **What Rancher does is a fact to look up, never to remember.** Most wrong review comments on this repository claimed
  something false about Rancher: a field that a resource does not have, a value the webhook refuses anyway, a merge
  patch said to replace what it merges. A claim about Rancher needs the line that proves it, in the sources
  `bash <rancher-sources.sh>` prints (`RANCHER`, `WEBHOOK`: the released version; `AGENT`, `UI`: who uses the answers).
  No proof: not a finding.
- **Only some models?** When a problem depends on the model or its provider, find out which ones, and set `models`
  (e.g. "Gemini only"). It is `"blocking": false` when those are few or not important: a preview or an old model, a
  small local one through Ollama, one custom endpoint. The important ones are the current OpenAI and Gemini models the
  product offers (`AVAILABLE_MODELS` in `app/routers/configuration.py` of rancher-ai-agent) and Claude on Bedrock.
- A case you left out for the first two reasons: one line in `summary`, nothing else.
- **Verify each claim before filing it** – run it, test it or trace it – and say how in `evidence`. A few lines of Go in
  a `_test.go` file of your own worktree, with the package's own fakes (`fake_client_test.go`, `pkg/client/test`), settle
  most questions faster than reading does. A fake client answers whatever the test gives it: it proves what the code
  does, not what Rancher does.
- **Libraries: read the version in `go.mod`** (`go doc <package>.<symbol>`, or its folder from `go list -m -f
  '{{.Dir}}' <module>`) – never your memory of them. The Go version there also has features you may not know: compile
  before saying that something does not.
- **Read `threads.json` and `discussion.json`** in the review folder: do not repeat a point already made there, nor one
  that was answered. The exception is a point said to be fixed that your own work shows is not: file it, with the link
  to its thread.
- **Point at code with permalinks** pinned to the head SHA:
  `https://github.com/rancher/rancher-ai-mcp/blob/<headSha>/<path>#L<n>`; for Rancher's, pinned to the tag you read.
- Work in your own `git worktree` (under the run directory) when you change or revert code to prove something; never
  change the working directory – other reviews read it at the same time.
- **Go**: `export PATH="$HOME/.local/bin:$PATH"` first. Test only the packages you need (`go test -p 2
  ./pkg/toolsets/core/rbac/`): the other reviews run at the same time, in the same container's memory. Never start the
  server or a tool against the cluster you run in: everything here works without one.

## Output

- `findings`: `[{ "path": "pkg/toolsets/core/get_nodes.go", "line": 42, "side": "RIGHT", "body": "…", "evidence": "…",
  "models"?: "…", "blocking"?: false }]`. `line` is a line of the diff (`"side": "LEFT"` for a removed one,
  `startLine` for a range); `path` and `line` null for a finding not about a specific line. `body`: what is wrong and
  why it matters, in a few sentences.
- `summary`: what you checked and what you filed, in one or two lines; or why nothing.
- A pull request whose scope this review does not apply to (see above) is `skipped`, with the reason.
