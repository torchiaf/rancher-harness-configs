---
name: test-coverage-review
description: For every behaviour a rancher/rancher-ai-mcp pull request adds or changes, finds the Go test that covers it and proves the test fails without the change; checks that what the tests feed the code is what Rancher really answers; files the behaviours with no such test. Use when asked whether a pull request is tested.
---

# Test coverage review

Coverage means **a test that fails without the change and passes with it**. A test file next to the code is not
coverage, and neither is a test that runs the function without asserting the new behaviour. Scope other than `code`:
`skipped`.

## 1. What needs a test

From `pr.diff` in the run's review folder, list each behaviour the pull request adds or changes: a branch, an error
handled, a request sent to Rancher, a field in the answer, a value refused, a tool registered or left out. Leave out
what has nothing to assert (a description's wording, logging, comments, moved code) and what is not worth a test: a
branch for a case that hardly ever happens. Then find the tests the pull request adds or touches, and those that
already exercise the changed files. Tests are next to the code, table-driven, with a fake dynamic client
(`fake_client_test.go`, `pkg/client/test`) or an `httptest` server; `tools_test.go` counts the registered tools and says which
ones read-only mode leaves out.

For a tool that writes, what matters is **the request it sends** – the patch or the object, not only the answer – and
that its plan shows the same one.

## 2. Prove each test catches a regression

1. It passes on the pull request: `go test -p 2 ./<package>/ -run '<Test>/<case>' -count=1`.
2. It fails without the change. In your own worktree – never in the working directory, which other reviews read:

   ```bash
   WT=<run directory>/worktrees/without-change
   git worktree add --detach $WT HEAD
   (cd $WT && git apply -R --include='<source file>' <run directory>/review/pr.diff && go test ./<package>/ -run '<Test>' -count=1)   # must FAIL
   ```

   It must fail on its assertion. "Does not compile" because the new function is gone proves nothing: then put back the
   function and take out only its behaviour. A test that still passes does not cover the behaviour, however close it
   looks.
3. Where a whole-file revert is too coarse, mutate one thing at a time – a condition, a boundary, a field's path, an
   `err` that is dropped – and check a test fails.
4. **What the fakes hide.** A fake client accepts a patch no server would, applies no rights, no defaults and no
   webhook, and returns the objects of the test. Compare the fixtures with the real thing: the fields and their types in
   the `RANCHER` folder that `bash <rancher-sources.sh>` prints. A fixture that has a field Rancher does not have, or a
   namespace that happens to be the one the old code would have built, makes the test pass for the wrong reason.

Remove the worktree when done (`git worktree remove --force $WT`).

## 3. What is a finding

A behaviour with no test that fails without it; also a test the pull request adds that passes without the change (say
what it asserts instead), and a fixture that is not what Rancher answers. State what is untested, and do not explain
what tests are for. What only a real Rancher shows needs manual steps in the pull request's description instead.

**All the gaps are one finding**, never one per behaviour: a review full of "no test for …" comments buries the rest.
File a single finding listing every gap as a bullet – what is untested and a permalink to the code – anchored on the
diff line of the first one (or `path`/`line` null when none is on a diff line). **At most five bullets**, the ones whose
break would hurt a user most: a wrong write, a wrong answer, a missing confirmation. Put the number of the others in its
last line, and name them in `summary` – nobody acts on a list of fifteen. No gap: no finding.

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
