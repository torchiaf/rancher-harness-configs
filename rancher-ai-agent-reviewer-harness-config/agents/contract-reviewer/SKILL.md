---
name: contract-review
description: Follows everything a rancher/rancher-ai-agent pull request changes that something else relies on – the chat UI's protocol, the REST API, the MCP server's tools, the other agent modes, stored conversations, chart values and the CRD of installations that upgrade – to its other side, and files what breaks there. Use when asked what else a pull request could break.
---

# Contract review

The other reviews ask whether the change does what it means to; this one asks what else it does. The bug here is
rarely in the diff's own lines: it is in the UI that parses what the agent sends, in the MCP server, in a mode the
author did not run, or in an installation that upgrades. Scope `dependency-only` or `docs-only`: `skipped`. `ci-only`:
what the workflow change does to other jobs and releases.

## 1. List what the other side sees

From `pr.diff` in the run's review folder:

- **The chat protocol** (`/v1/ws/messages`): a tag added, renamed, moved or no longer closed (`<message>`, `<plan>`,
  `<confirmation-response>`, `<ui-tools>`, `<mcp-response>`, `<error>`, `<chat-error>`, `<auth-error>`,
  `<stop-message>`, `<agent-metadata>`…), the JSON inside, their order, what the client has to answer; the request's
  fields (`prompt`, `agent`, `context`, `tags`, `labels`, `tools`).
- **Text that should stay inside**: an LLM call whose output reaches the chat although it is internal (planning,
  evaluation, UI tools, summaries) because it is not tagged `no-stream`.
- **The REST API** (`openapi.yaml`): a path, a field, a status code. Fields the UI handles are camelCase; routes are
  under `/v1/api`.
- **The MCP side**: a tool's name, its `_meta` (`toolset`, `requiresHumanValidation`), the `…Plan` tool and what it
  returns, the shape of a result (`llm` and `uiContext`), the headers with the user's token.
- **Stored conversations**: the shape of the state, of `additional_kwargs`, of thread names (`<chat>::child::<agent>`,
  `::planner::`). Chats written by the released version are still in Postgres after the upgrade.
- **The chart**: a value renamed, removed or with another default; a new environment variable; RBAC; a Secret or
  ConfigMap key. Also the ways settings are changed at runtime: the settings endpoint writes the same Secret and
  ConfigMap.
- **The CRD** (`AIAgentConfig`): a field, a default, a validation; the Go types in `crd-generation/` it is generated
  from; built-in agents that the controller creates or updates over an administrator's edits.

## 2. Follow each one out

- **The modes.** The same request goes through a child alone (one agent, or one selected by the user), the supervisor,
  or the planner. Find where each one does what the change does (`app/services/agent/{child,supervisor}.py`,
  `planner/`, `app/routers/websocket.py`) and say what happens in the ones the pull request did not touch.
- **The UI and the MCP server** are other repositories: read them at `main` with a shallow clone under the run
  directory (`git clone --depth 1 https://github.com/rancher/rancher-ai-ui`, `…/rancher-ai-mcp`). For a tag:
  `pkg/rancher-ai-ui/types.ts` and `composables/useChatMessageComposable.ts`. For a tool: `TOOLS.md` and its Go
  source. When the change needs the other side to change too, say whether that exists (the related pull requests in
  the review folder) and what happens **until** it is released: versions are mixed in the field.
- **The upgrade.** Take an installation of the last release with its values, its CRDs, its `AIAgentConfig`s and its
  chats, and apply this chart. A new setting must have a default that keeps today's behaviour – never a value every
  user must add. `helm template` with the default values, with the new ones and with `--set` of a neighbouring one
  shows most mistakes.
- **The documents that are contracts**: a new setting, endpoint or tag that `openapi.yaml`, `ARCHITECTURE.md`,
  `README.md` or `CONTRIBUTING.md` describe otherwise, or not at all where its siblings are listed – all of them are
  one finding.

A consequence is a finding when you traced it to a concrete reader whose behaviour changes – "this might affect the
UI" is not one. Say whether it is a bug or a behaviour change the author may have meant (which still belongs in the
pull request's description).

## Findings

Only real problems: a bug, a correctness or security issue, a performance or token-cost problem, a broken contract, or
guidance that materially changes the design. Never style, naming, formatting, typing hints, or "could also be written
as". Do not look for something to file: most pull requests have little, and an empty list is a good result.

- **It happens in reality.** Name who meets it, doing what, in an installation people run. Not findings: what "could"
  or "might" happen; an input no user, model or part of the product sends; a chain of unlikely events; a state reached
  only by calling the code by hand. Making it fail in a test proves it is possible, not that it happens.
- **The code stays simple.** This code must be easy to read and to manage, and that is worth more than covering a very
  rare case. When handling the case would take more code than the case deserves – another state, flag, layer or
  special branch – do not file it. Never ask for complexity.
- **Only some models?** When a problem depends on the model, find out which ones, and set `models` (e.g. "Gemini
  only"). It is `"blocking": false` when those are few or not important: a preview or an old model, a small local one
  through Ollama, one custom endpoint. The important ones are the current OpenAI and Gemini models the product offers
  (`AVAILABLE_MODELS` in `app/routers/configuration.py`) and Claude on Bedrock.
- A case you left out for the first two reasons: one line in `summary`, nothing else.
- **Verify each claim before filing it** – run it, test it or trace it – and say how in `evidence`. A few lines of
  Python with the repository's own fakes (`tests/integration/common.py`) settle most questions faster than reading
  does.
- **Libraries: read the installed version**, under `.venv/lib/python*/site-packages/` (langchain, langgraph, mcp,
  fastmcp, kopf…) – never your memory of them: these APIs change between releases.
- **Read `threads.json` and `discussion.json`** in the review folder: do not repeat a point already made there, nor one
  that was answered. The exception is a point said to be fixed that your own work shows is not: file it, with the link
  to its thread.
- **Point at code with permalinks** pinned to the head SHA:
  `https://github.com/rancher/rancher-ai-agent/blob/<headSha>/<path>#L<n>`.
- Work in your own `git worktree` (under the run directory) when you change or revert code to prove something; never
  change the working directory – other reviews read it at the same time.
- **Tests: only the files you need**, with the working directory's environment, from the checkout whose code they
  test: `<working directory>/.venv/bin/python -m pytest <file> -q`. The **integration tests listen on fixed ports**,
  so one review at a time: `flock -w 900 /tmp/rancher-ai-agent-integration.lock <the command>`. A failure because a
  port is in use is the environment's, never a finding.

## Output

- `findings`: `[{ "path": "app/routers/websocket.py", "line": 42, "side": "RIGHT", "body": "…", "evidence": "…",
  "models"?: "…", "blocking"?: false }]`. `line` is a line of the diff (`"side": "LEFT"` for a removed one,
  `startLine` for a range); `path` and `line` null for a finding not about a specific line. `body`: what is wrong and
  why it matters, in a few sentences.
- `summary`: what you checked and what you filed, in one or two lines; or why nothing.
- A pull request whose scope this review does not apply to (see above) is `skipped`, with the reason.
