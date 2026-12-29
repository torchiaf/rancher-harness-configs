---
name: test-coverage-review
description: For every behaviour a rancher/rancher-ai-agent pull request adds or changes, finds the unit or integration test (pytest) that covers it and proves the test fails without the change; files each behaviour with no such test. Use when asked whether a pull request is tested.
---

# Test coverage review

Coverage means **a test that fails without the change and passes with it**. A test file next to the code is not
coverage, and neither is a test that runs the function without asserting the new behaviour. Scope other than `code`:
`skipped`.

## 1. What needs a test

From `pr.diff` in the run's review folder, list each behaviour the pull request adds or changes: a branch, an error
handled, an event sent to the chat, a state update, an endpoint, a condition in the chart that the code relies on.
Leave out what has nothing to assert (a prompt's wording, types, logging, comments, moved code) and what is not worth
a test: a branch for a case that hardly ever happens. Then find the tests the pull request adds or touches, and those
that already exercise the changed files:

- `tests/unit/` mirrors `app/`: one function or class, everything else mocked;
- `tests/integration/`: a whole conversation over the WebSocket, with a fake model and mock MCP servers – for one
  agent (`test_single_agent.py`), the supervisor (`test_multi_agent.py`) and the planner (`test_planner_agent.py`).

A change to what a conversation does – an event, its order, a stop, a confirmation, the history – belongs in an
integration test **of each mode it reaches**: these bugs live between the parts that a unit test mocks.

## 2. Prove each test catches a regression

1. It passes on the pull request: `.venv/bin/python -m pytest <file>::<test> -q`.
2. It fails without the change. In your own worktree – never in the working directory, which other reviews read:

   ```bash
   PY="$PWD/.venv/bin/python"; WT=<run directory>/worktrees/without-change
   git worktree add --detach $WT HEAD
   (cd $WT && git apply -R --include='<source file>' <run directory>/review/pr.diff && "$PY" -m pytest <file>::<test> -q)   # must FAIL
   ```

   It must fail on its assertion. An import error because the new function is gone proves nothing: then put back the
   function and take out only its behaviour. A test that still passes does not cover the behaviour, however close it
   looks.
3. Where a whole-file revert is too coarse, mutate one thing at a time – a condition, a boundary, an `await`, an
   `except` – and check a test fails.
4. **What the mocks hide.** A `MagicMock` accepts any call and any attribute: check a mocked client is called the way
   the installed library works (`spec=`, or read it), that an `AsyncMock` is awaited, that a fake tool result has the
   MCP server's real shape, and that the error raised is the type the library raises. A test that patches the function
   under review tests the patch.

Remove the worktree when done (`git worktree remove --force $WT`).

## 3. What is a finding

A behaviour with no test that fails without it; also a test the pull request adds that passes without the change (say
what it asserts instead). State what is untested and which kind of test fits, and do not explain what tests are for.
What only a real model or a real Rancher shows (the wording of an answer, a provider's error) needs manual steps in
the pull request's description instead.

**All the gaps are one finding**, never one per behaviour: a review full of "no test for …" comments buries the rest.
File a single finding listing every gap as a bullet – what is untested, the kind of test that fits, and a permalink to
the code – anchored on the diff line of the first one (or `path`/`line` null when none is on a diff line). No gap: no
finding.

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
