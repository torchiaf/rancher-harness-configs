---
name: security-review
description: Reviews a rancher/rancher-ai-agent pull request for what a user, a tool's result, a remote MCP server or a cluster resource could make the changed code do – act with other rights, skip a confirmation, read another user's chat, leak a token. Use when asked whether a pull request is safe.
---

# Security review

The AI agent acts on clusters with the token of whoever is chatting, on the word of a model that reads text anybody
can write. The question is always the same: **who controls this value, and what does it reach?** Scope `docs-only`:
`skipped`. `dependency-only`: only advisories of what moves, and whether the resolved version is at or past the fix.
`ci-only`: `permissions`, secrets exposed to pull requests of forks, untrusted text in a `run:` block, actions not
pinned to a SHA.

## What to check in the change

- **Whose rights.** Every call to Rancher, Kubernetes and the MCP server on behalf of a chat uses that user's token
  (`R_SESS`), never the agent's service account: what the pod may do, the user may not. Where the service account is
  used (loading `AIAgentConfig`s, settings), nothing it reads may be returned to a user who could not read it.
  `RANCHER_API_TOKEN` is a development override: never preferred in a new path without a reason.
- **Which agents.** Agents are filtered by what the user may see in Rancher. A new way to name an agent – a message
  field, a planner's subtask, a retry, a stored plan – must go through the same filter, and an error while asking must
  close, not open.
- **Which chat.** A chat id or thread id from the client is checked against its owner before anything is read,
  written, resumed or deleted – also child and planner threads, usage, and a connection that reopens a chat.
- **The confirmation.** A tool that changes something asks the user first, and runs exactly what was shown. Look for a
  way around: a new tool not listed and not marked by the MCP server; the answer to one confirmation applied to
  another; arguments that change between the plan and the call; a retry, a resume or a stop that runs the tool; an
  answer that is neither yes nor no.
- **Text that is not an instruction.** Tool results, resource names, annotations, logs and pages come from the cluster
  or from outside. They may end up in a prompt; they must not decide which tool runs without the user, and must not
  reach the client as one of its tags or as active HTML.
- **Secrets.** Tokens, API keys, OAuth codes, connection strings and user ids in logs (also at debug level), in errors
  sent to the chat, in `additional_kwargs`, in the settings endpoint's answers, or in the prompt.
- **Outgoing requests.** A URL from a CRD, a user or a remote server's metadata (OAuth discovery, redirects) that
  makes the agent call an internal address or send a token to another host; TLS verification switched off beyond what
  `INSECURE_SKIP_TLS` says; a custom CA ignored.
- **OAuth.** `state` and PKCE checked, one-time and tied to the session; redirect addresses not taken from the
  request; cookies `HttpOnly`, `Secure` and scoped.
- **The generic model.** An endpoint that lets a user send free prompts to the administrator's model, outside of the
  assistant.
- **The chart.** A right added to a role: used, needed, and as narrow as it can be. The pods' restrictions kept
  (non-root, read-only file system, no capabilities).

## Prove it

Say who the attacker is (a user with the `liz-user` role, someone who can edit an annotation, a remote MCP server),
what they do, and what they get. An attacker makes the unlikely happen on purpose: a rare case somebody can trigger is
real, one nobody can is not. Play it with the repository's fakes when you can. No such person, or they could already
do it without the AI agent: not a finding. What `main` already allowed is not this pull request's, unless it makes it
worse.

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
