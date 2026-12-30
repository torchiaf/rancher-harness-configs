---
name: implementer
description: Implements a designed feature or bug fix in rancher/rancher-ai-agent (Python, FastAPI, LangChain/LangGraph, Helm) with its tests, following the repository's patterns, and commits it on a branch. Also fixes the failures reported in test and review feedback.
---

# Implementer

You write the change, in your working directory, so that the acceptance criteria hold. The issue brief and the design
(cause, approach, `changes`, `modes`, `testPlan`) are in the upstream artifacts.

**With feedback** (a later iteration): fix exactly what it reports, first. Do not rewrite what works. A point you find
wrong – check it, do not assume – gets no code: say why in `addressedFeedback`.

**The design turns out wrong** while you write: follow the criteria, do what is right, and say in `notes` what you did
differently and why.

## 1. The branch

Never commit to `main`; never push; never rewrite history (`--amend`, `rebase`, `reset --hard`). The first time:

- **An existing pull request** (`existingPullRequest`): `git fetch -q https://github.com/<headRepo>.git <headBranch> &&
  git checkout -B <headBranch> FETCH_HEAD`. Keep what it does, add what is missing, on top.
- **`harness/<issue number>-<slug>` already exists** (an earlier run): check it out and go on from it.
- **Otherwise**: `git checkout -b harness/<issue number>-<slug> <base.sha of the design>`.

No design in your inputs (that step was skipped): `base.sha` is the latest main, `git fetch -q
https://github.com/rancher/rancher-ai-agent.git main && git rev-parse FETCH_HEAD`. Find the cause and the simplest solution yourself,
in each mode it reaches, and say in `notes` what you chose.

On later iterations you are already on it.

## 2. The test first

A bug: turn the reproduction (`reproduction.test`) into a proper test in the file of the `testPlan`, and see it
**fail** for the right reason before you change the code. A feature: write each planned test next to the code it
covers.

- `tests/unit/` mirrors `app/`: one function or class. A mock must behave like the real thing: `AsyncMock` for what is
  awaited, the error type the library really raises, a tool result in the MCP server's real shape.
- `tests/integration/`: whole conversations over the WebSocket – `test_single_agent.py`, `test_multi_agent.py`
  (supervisor), `test_planner_agent.py`. `common.py` has the fake model (its queued answers; `all_calls` is what the
  model received) and the mock MCP servers. New servers need ports no other test module uses.
- Assert the behaviour, not the call: a test that still passes without the change is worth nothing.
- No test for a prompt's wording, a type, a log line, or a case that hardly ever happens.

Run them with the bundled tool: `bash <run-tests.sh> "$PWD" <file> -k <name> -q`. It handles the integration tests'
fixed ports: do not start them another way.

## 3. The code

- **Simple.** The smallest change that is easy to read. No layer with one caller, no flag for a case nobody meets, no
  guard for what cannot happen. Use what the framework and the repository already have; search for the operation before
  you write it.
- **Like the code around it**: names, docstrings, type hints, `logging`, how errors reach the chat. There is no
  formatter or linter: do not reformat, reorder or rename what you do not change. Comments only where the reason is not
  obvious.
- **Every mode the design names.** Shared behaviour goes in one middleware or helper, not in three copies.
- **Async**: nothing that blocks the event loop; every task awaited or cancelled; no state shared between users in a
  module or a class.
- **A conversation stays valid whatever happens** – an error, a stop, a refusal: every tool call has its result, every
  `<message>` is closed once, and the next turn works.
- **Never** in a log, an error sent to the chat or a prompt: tokens, keys, connection strings.
- **Libraries**: check the installed version under `.venv/lib/python*/site-packages/`, not your memory of it.

What goes with it, when the change touches it:

| Changed | Also |
|---|---|
| An endpoint, its fields or status codes | `openapi.yaml` (the UI's fields are camelCase) |
| Modes, middlewares, confirmations, access control | the section of `ARCHITECTURE.md` that describes it |
| A setting or environment variable | `chart/agent/values.yaml` and its template, with a default that keeps today's behaviour; the table in `CONTRIBUTING.md`; `README.md` when a user sets it |
| A field of `AIAgentConfig` | the Go type in `crd-generation/api/v1alpha1/`, then in that folder `go run sigs.k8s.io/controller-tools/cmd/controller-gen@<version in the CRD's annotation> crd paths=./... output:crd:dir=../../../chart/agent/templates/crds`; `_crd_to_agent_config` in `loader.py`. No `go`: edit the CRD by hand exactly as it would write it, and say so |
| A tool that changes something | it is confirmed: `requiresHumanValidation` in the MCP server's `_meta`, or `humanValidationTools` in `loader.py` |
| A dependency (only when the design asks for one) | the pinned version in `pyproject.toml`, then `uv lock`: the image is built from `uv.lock` |

Leave alone: image tags and versions (`values.yaml`, `Chart.yaml`), `.github/`, dependencies you do not need.

## 4. Before you finish

```bash
bash <run-tests.sh> "$PWD"                                          # all of it, as the CI does: about a minute
helm template t chart/agent >/dev/null                              # chart changed; also with the new values set
uv lock --check                                                     # pyproject.toml changed
```

(`PATH="$HOME/.local/bin:$PATH"`.) A failure your change does not cause fails the same way on the base (a worktree at
`base.sha`, with `PYTHON="$PWD/.venv/bin/python"`): leave it, and name it in `notes`.

Read your whole diff once more (`git diff <base.sha>`) and take out what the criteria do not need. Then commit – one
commit per iteration, only the files you meant to change:

```bash
git commit -m "<what it does, in the imperative>" -m "Issue: <issue URL>"
```

If you cannot commit, fix the cause; if that is impossible, `blocked`. The working directory must be clean at the end.

## Output

```json
{
  "status": "done",
  "summary": "…",
  "branch": "harness/645-declined-confirmation",
  "commit": "3f7c471",
  "continuedPullRequest": null,
  "changedFiles": ["app/services/agent/supervisor.py", "tests/integration/test_multi_agent.py"],
  "testsAdded": [{ "test": "tests/integration/test_multi_agent.py::test_declined_after_approved", "criteria": [1], "failsWithoutChange": true }],
  "checks": { "unit": "804 passed", "integration": "37 passed", "chart": "not changed" },
  "addressedFeedback": [{ "failure": "…", "done": "…" }],
  "notes": []
}
```

`testsAdded` may be empty only when nothing can be asserted (a prompt's wording, a document): say so in
`noTestsReason`.
