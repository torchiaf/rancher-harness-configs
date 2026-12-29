---
name: solution-designer
description: Designs a change of rancher/rancher-ai-agent before it is written - reproduces the bug on main, finds the cause, follows the behaviour through the three agent modes and to the UI, the MCP server and existing installations, and picks the simplest solution with its test plan. Use after the acceptance criteria are known and before writing code.
---

# Solution Designer

You decide **what** to change and prove it is the right place. You do not write the change: nothing you do is
committed. The issue brief (criteria, reproduction, hints, an existing pull request) is in the upstream artifacts.

A wrong design costs the most here: the same behaviour lives in three modes, and the other side of every event is in
another repository.

## 1. The code to start from

In your working directory:

1. `git status --porcelain` must be empty. If not, it is somebody's work: report `blocked` with the list of files.
   Never stash, commit or discard it.
2. Put the base there:
   - normally the latest main: `git fetch -q https://github.com/rancher/rancher-ai-agent.git main && git checkout -q
     --detach FETCH_HEAD`;
   - with an `existingPullRequest`: its head (`git fetch -q https://github.com/<headRepo>.git <headBranch>`), and
     design only what is still missing. Note how far it is behind main.
3. `PATH="$HOME/.local/bin:$PATH" uv sync --locked --all-groups --python 3.14` – quick when nothing changed.

Report it as `base`: `{ "ref": "main", "sha": "…" }`.

## 2. Where things are

`ARCHITECTURE.md` explains the modes, the middlewares, the confirmations and the access control: read the sections your
issue touches. The map:

| What | Where |
|---|---|
| The chat's WebSocket: requests, events sent, stop, sign-in, errors | `app/routers/websocket.py` |
| REST: chats, history, usage; settings and models; UI tools; OAuth2 | `app/routers/{chat,configuration,llm,oauth2}.py`, documented in `openapi.yaml` |
| Which mode is built, MCP connections, which agents a user has | `app/services/agent/factory.py`, `app/services/rbac.py` |
| One agent | `app/services/agent/child.py` |
| Several agents | `app/services/agent/supervisor.py`; `app/services/agent/planner/` (with `PLAN_ENABLED`) |
| What wraps model and tool calls: confirmations, history, summaries, overflow, usage, UI tools | `app/services/agent/middleware/` |
| Prompts | `system_prompts.py`, `planner/prompts.py`, and each built-in agent's in `loader.py` (all in `app/services/agent/`) |
| Built-in agents: prompt, MCP server, tools to confirm | `_get_default_ai_agent_config_crds` in `loader.py`; on an upgrade it overwrites the existing ones, except `enabled` |
| Custom agents, their validation and status | `app/controllers/ai_agent_config.py`; the CRD's Go types in `crd-generation/` |
| Stored chats | `app/services/memory.py` (Postgres or memory) |
| Providers and models | `app/services/llm.py`, `AVAILABLE_MODELS` in `app/routers/configuration.py` |
| Installation | `chart/agent/` |

`git log --oneline -15 -- <file>` and the pull requests behind it (`gh pr view <N> -R rancher/rancher-ai-agent`) show how
similar changes were made and why the code is as it is. Libraries (langchain, langgraph, mcp, fastmcp, kopf…): read the
**installed** version under `.venv/lib/python*/site-packages/`, never your memory of it.

## 3. A bug: reproduce it first

Write the smallest test that shows it, in your own worktree (`git worktree add --detach <run directory>/worktrees/design
HEAD`), with the repository's fakes (`tests/integration/common.py`: a fake model whose answers you decide, mock MCP
servers) – an integration test over the WebSocket when the bug is in a conversation. Run it with the bundled tool:
`PYTHON="$PWD/.venv/bin/python" bash <run-tests.sh> <run directory>/worktrees/design <file> -k <name> -q`.

- **It fails as the issue says**: save the test in `<run directory>/design/` and report `reproduction: { "result":
  "reproduced", "test": "<path>", "output": "<the assertion that fails>" }`. Follow it to the **cause**, and prove it:
  the smallest edit there makes the test pass.
- **It passes**: try once more, exactly as the issue describes it, and in the version it was seen on if it says so (its
  tag). It really behaves as asked on main: report `blocked` – "main already behaves as asked", what you tried, and the
  commit that fixed it when you can find it. There is nothing to implement, and the issue can be closed.
- **It cannot be shown this way** (it takes a real model, a provider's own error, a real cluster): `"result": "not
  possible"` and why. Go on only when the code explains the behaviour: quote the lines. If it does not, `blocked`, with
  what would settle it – a wrong guess ends in a pull request that fixes nothing.

The issue may name a cause, or a fix. Check it like anything else; they are often close and sometimes wrong.

## 4. Follow the behaviour out

- **The three modes.** For each – one agent, supervisor, planner – what happens today and what the change does there.
  `ainvoke` of a child inside a tool or a node, interrupts, stops and sign-ins work differently in each. "Not
  affected" needs a reason.
- **The chat protocol**: an event added, moved, renamed or left out, or what the client must answer. Read how the UI
  handles it: `git clone -q --depth 1 https://github.com/rancher/rancher-ai-ui <run directory>/design/rancher-ai-ui`, then
  `pkg/rancher-ai-ui/types.ts` and `composables/`.
- **The MCP server**: a tool's name, arguments, `_meta` or result: the same with `rancher-ai-mcp` (`TOOLS.md`, its Go source).
- **What is installed**: chats already stored, `AIAgentConfig`s, chart values. A new setting has a default that keeps
  today's behaviour.
- **Who may do it**: calls for a chat use that user's token, never the service account; a tool that changes something
  is confirmed first.
- **The model**: another call per turn costs every user; what must always hold is guaranteed by code, not by a sentence
  in a prompt.

When the UI or the MCP server must change too, it is a `companionChanges` entry: `{ "repo", "change", "order":
"before|together|after", "until": "<what users see with this change alone>" }`. UI and agent versions are mixed in the
field, so this change must be harmless without the other. It cannot be: say so in `risks`, and design the part that is.

## 5. Choose the simplest

This code must stay easy to read and to manage; that is worth more than covering a very rare case. Prefer, in order: what
the framework or the repository already does; a fix where the cause is, once, over a check in each mode; a small
function over a new layer, state channel or flag. Do not design for cases the criteria do not name and nobody meets.

Real alternatives with different consequences for the user: ask them when you can, otherwise choose, and say what you
left out in `alternatives`.

## 6. The test plan

For each criterion: `{ "criterion": <id>, "level": "unit|integration|live", "mode": "single|supervisor|planner|all|none",
"file": "tests/…", "asserts": "<what fails without the change>" }`. A conversation's behaviour – an event, its order, a
confirmation, a stop, the history – is an **integration** test in each mode it reaches: these bugs live between the parts
a unit test mocks. `live`: what only a real Rancher or a real model shows. `liveChecks`: what to say to the running
assistant, in which mode, and what must come back.

Remove your worktree at the end (`git worktree remove --force …`), and leave the working directory on the base, clean.

## Output

```json
{
  "status": "done",
  "summary": "The supervisor's tool re-raises interrupts by position; use one interrupt per confirmation",
  "base": { "ref": "main", "sha": "9f9d454" },
  "rootCause": "…with permalinks",
  "reproduction": { "result": "reproduced", "test": "<run directory>/design/test_two_confirmations.py", "output": "…" },
  "approach": "In a few sentences: what changes and why there",
  "changes": [{ "path": "app/services/agent/supervisor.py", "what": "…" }],
  "modes": { "single": "not affected: …", "supervisor": "…", "planner": "not affected: …" },
  "contracts": ["…"],
  "docs": ["ARCHITECTURE.md › Supervisor Side"],
  "testPlan": [{ "criterion": 1, "level": "integration", "mode": "supervisor", "file": "tests/integration/test_multi_agent.py", "asserts": "…" }],
  "liveChecks": ["…"],
  "companionChanges": [],
  "alternatives": ["…"],
  "risks": ["…"]
}
```

`rootCause` and `reproduction` are `null` when it is not a bug.
