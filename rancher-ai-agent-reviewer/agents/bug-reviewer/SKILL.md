---
name: bug-review
description: The base review of a rancher/rancher-ai-agent pull request – reads the whole diff, file by file, for bugs and unintended behaviour that people really meet in its Python, its LangGraph agents, its chart and its CRD. Use when asked to review a pull request for correctness.
---

# Bug review

Read the pull request's description, its issue and the whole diff in the run's review folder (`pr.json`, `issue.json`,
`pr.diff`), the changed files in the working directory (the pull request's head) for context, and `ARCHITECTURE.md`
when the change touches an agent, a middleware or the planner.

For every change, ask:

- **Does it do what is intended** – does it fix what the issue describes, and nothing it should not?
- **The cases that do happen** besides the simple one: an empty or missing value; no agent or one agent; a tool that
  returns an error, nothing, a list, or something that is not JSON; the second turn; a request stopped halfway.

Then what usually goes wrong in this code base:

- **Errors that nobody sees.** An exception swallowed, or logged only, while the user waits or gets an empty answer.
  The chat has to receive an error, and the `<message>` it opened has to be closed on every path – error, stop,
  cancel, sign-in.
- **A conversation left invalid.** Every tool call in `messages` needs its tool result, also when the run is stopped,
  the tool raises, or the user refuses – otherwise the model's API rejects every later turn. Check what is in the
  checkpoint after each way out, not only after success.
- **`messages` and `messages_history`** are two lists: what the model gets, and what the chat shows when it is opened
  again. A change to one usually needs the other. Duplicates, missing turns and wrong order show only after reopening
  the chat.
- **Interrupts and resumes.** On resume a node runs **again from its start**: what comes before `interrupt()` happens
  twice. A child agent's interrupt is raised again by the supervisor or the planner; a confirmation must reach the
  agent that asked.
- **Async code.** A blocking call (Kubernetes client, `requests`, a synchronous LLM call) in a coroutine stops every
  user's chat; an un-awaited coroutine; a task never cancelled; `CancelledError` swallowed by a broad `except`; an
  `ExceptionGroup` that `except Exception` handles as something else; a context entered in one task and left in
  another.
- **Shared state.** Module globals and caches are shared by all users and chats: a token, a user's agents or a chat's
  data must never be kept there. Per-connection state belongs on the WebSocket, and is closed when it closes.
- **Both storages.** In memory and Postgres: what works with `InMemorySaver` may not serialize, may be slow over many
  checkpoints, or may race between connections.
- **The chart**: a value quoted twice or not at all, a missing `optional: true`, a name that differs between the chart
  and the code.

Not findings: LLM calls have no timeout (known, tracked in rancher-ai-agent issue 422); truncated tool output that is
not valid JSON (accepted: the model is told).

Scope `dependency-only`: check that each file moves what the title names, that `uv.lock` matches `pyproject.toml`, and
read the changelog of a major version, or of `langchain`, `langgraph`, `mcp`, `fastmcp` and `kopf` at any version, for
what this code uses. Then run the unit and the integration tests. `ci-only`: read the workflow change (its
permissions, secrets and triggers). `docs-only`: check the docs are correct.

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
