---
name: simplicity-review
description: Looks for a meaningfully simpler way to write what a rancher/rancher-ai-agent pull request adds – less state, fewer layers, something LangChain, LangGraph or the repository already does – and files it only when the simpler version removes a real concept and behaves the same. Use when asked whether a pull request could be simpler.
---

# Simplicity review

Not "would I have written it differently", but: does the change carry complexity the next person to touch it pays for?
Most pull requests have nothing worth saying here. Scope other than `code`: `skipped`.

Read the added code as a whole (`pr.diff` in the run's review folder), not hunk by hunk: complexity lives in how the
pieces relate – a state channel only one node reads, a flag passed through three functions, a second place that builds
the same event.

## What counts

- **Something the framework already does**: LangChain and LangGraph have middlewares, reducers, retries, interrupts,
  summarization and message ids. Read the installed version (`.venv/lib/python*/site-packages/`) before claiming it,
  and check it behaves the same.
- **Something the repository already has**: another way to read the session token, load the Kubernetes configuration,
  decide TLS verification, build a tag, or name a child's thread. Search for the operation, not the name.
- **The same thing in three modes**: logic copied into the child, the supervisor and the planner that a shared
  middleware or helper would hold once.
- **State that could be derived**, and flags set but never read – also in `additional_kwargs`, which end up in the
  database.
- **A layer with one caller**: a wrapper, a class or a factory used once that only adds indirection.
- **Code for cases that do not happen**: state, options or handling added for a situation nobody meets.
- **Branches that cannot happen**: a guard for a value the caller rules out, a `try`/`except` around code that cannot
  raise or whose caller already handles it.
- **A prompt doing the code's work**: instructions that repeat what the tools, the RBAC filter or a middleware already
  guarantee.
- **Leftovers**: a function, a value, an endpoint or a dependency the change made unused, or that belongs to another
  change.

Never: naming, formatting, ordering, a rewrite that is shorter but as complex, a pattern the surrounding file already
uses consistently.

## Prove it

Write the simpler version, check every caller (`grep -rn`) and every branch the original handles, and run the tests
that cover it against your version in your own worktree. File it only when it removes a concept – a state channel, a
layer, a second source of truth, a special case – or a clear share of the code. The finding says what can go and why
that is safe.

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
