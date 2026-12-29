---
name: llm-behaviour-review
description: Reviews what a rancher/rancher-ai-agent pull request changes for the model – prompts, tool names and descriptions, what goes into the context, how many calls a turn makes, and how each provider answers – and files what makes the assistant answer wrong, cost more or fail on a provider. Use when a change touches prompts, messages, tools, middlewares or a provider.
---

# LLM behaviour review

Half of this product is text sent to a model. A wrong sentence in a prompt is a bug no test shows, and one more call
per turn is a cost every user pays. Read what the model **receives**, not the code that builds it.

Applies when the diff changes a prompt, a description, the messages or tools given to a model, a middleware, the
number or order of model calls, or `app/services/llm.py`. Otherwise, and for a scope other than `code`: `skipped`.

## 1. See the actual request

Play a turn that goes through the change, with the repository's fake model
(`FakeMessagesListChatModelWithTools.all_calls` holds every request) – with one agent, the supervisor, and the planner
when it is reached – and write out the messages of each call: before the change (your own worktree of the base) and
after it. Compare the two.

## 2. What to look for

- **Contradictions.** The system prompt of a child is its own text plus the shared instructions, the planner's or the
  supervisor's. A new sentence may say the opposite of one already there, or of the default: "do not ask" next to "ask
  when information is missing".
- **Who reads it.** A child's answer may be read by the user, by the supervisor or by the planner. Instructions for
  one are wrong for the others. An `AIAgentConfig`'s own prompt, written by an administrator, comes first and may be
  anything.
- **Instructions no model follows for sure.** When it must hold – a confirmation, a limit, a format – code has to
  guarantee it. Structured output that is parsed: what happens with Markdown around it, a missing field, plain text
  instead of a tool call?
- **What the context holds.** Tool results kept in full, the same list twice, internal data (ids, YAML, UI payloads)
  the model does not need; and the reverse: something removed or summarized that a later turn needs, such as which
  cluster is meant or that an action was refused.
- **Cost.** Model calls per turn, before and after; a loop that can call the model many times on a request that cannot
  succeed; a changing value (a time, an id) at the start of the prompt, which defeats the provider's prompt cache.
  Give the numbers you counted.
- **Providers.** OpenAI, Gemini, Bedrock, Ollama and compatible endpoints differ: content is a string or a list of
  blocks; thinking comes as separate blocks; tool call ids may be missing; errors have other types (a context that is
  too long is not the same exception everywhere); some reject an empty message, two messages of the same role in a
  row, a tool call without its result, or a system message that is not the first. Read the installed `langchain-*`
  package for the ones the change relies on, and say which models a difference affects.
- **Models by name.** A list or a check of model names that is out of date the day it is merged, or that excludes
  custom ones.
- **Usage accounting**: a model call added without its tokens being recorded.

## 3. What is a finding

A concrete request and what goes wrong with it: "with two agents, the third call holds the 40 KB tool result twice".
For a provider: which models, checked in the installed package or their documentation. An impression of how a model
might react is not a finding; a contradiction between two sentences it receives is – quote both.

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
