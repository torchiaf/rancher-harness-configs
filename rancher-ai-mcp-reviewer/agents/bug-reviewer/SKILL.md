---
name: bug-review
description: The base review of a rancher/rancher-ai-mcp pull request – reads the whole diff, file by file, for bugs and unintended behaviour that people really meet, in its Go code, its tools and its server. Use when asked to review a pull request for correctness.
---

# Bug review

Read the pull request's description, its issue and the whole diff in the run's review folder (`pr.json`, `issue.json`,
`pr.diff`), and the changed files in the working directory (the pull request's head) for context.

For every change, ask:

- **Does it do what is intended** – does it fix what the issue describes, and nothing it should not?
- **The cases that do happen** besides the simple one: a list that is empty; a name that does not exist; a resource
  that is being created or deleted, so that its status is not there yet; a cluster that is not connected; a second page.

Then what usually goes wrong in this code base:

- **An error that becomes a wrong answer.** The model believes what the tool returns and tells it to the user. A failed
  list or a 403 that ends as "no resources found", an empty total or "no user is affected" is worse than an error:
  the user acts on it. An optional part that failed (metrics, logs) has to be named in the answer.
- **Unstructured objects.** `NestedString` and its siblings return `found`: a missing field, an empty one and one of
  another type (`int64` or `float64`, a quantity as a string) are different things, and a type assertion without `ok`
  panics on the first. `NestedMap` copies, `NestedFieldNoCopy` does not: what was changed may not be in the object, or
  may be when it should not.
- **A patch does more or less than it says.** A merge patch merges maps and replaces lists; a JSON patch `add` replaces
  a key that exists and fails when its parent does not, and a `/` in a key is written `~1` (labels and annotations have
  one). An index into a list (a machine pool) may point elsewhere by then: a `test` before it is this code's own way
  to guard that.
- **The plan and the tool are two code paths.** What the user confirms is computed by one and done by the other:
  different defaults, a check only one of them has, a generated name that changes in between.
- **Counting and paging.** Limit, offset, "more available" and the total have to agree with the list after the filters;
  a sort that is not stable moves items between pages; quantities are compared as quantities (`1Gi`, `1000m`), not as
  text; `Limit` of the API server returns a part, silently, when nobody reads `continue`.
- **Names and IDs.** A cluster has a management ID (`c-m-…`), a provisioning name with its namespace (`fleet-default`),
  and a display name with spaces and capitals; a project has an ID and a display name, and its namespace is
  `status.backingNamespace`, not always `<cluster>-<project>`. See which one each call needs, and which one it gets.
- **What outlives the call.** Tools serve many users in one process: a package variable, a cache or a client kept from
  one call must not hold what depends on the user. A request, a log stream or a wait needs the call's context, and an
  end; a job or a pod the tool creates has to be deleted also when it fails.

Scope `dependency-only`: check that each file moves what the title names and that `go mod tidy` changes nothing (in
your worktree); `rancher/pkg/apis` and the `k8s.io` modules move together (the comment above `replace` in `go.mod`); for
a major version, or for `go-sdk`, `jsonschema-go`, `client-go`, `fleet` and `rancher` at any version, read the changelog for
what this code uses, and compare the tools (`tools.txt`: a library can change every schema). `ci-only`: read the
workflow change. `docs-only`: check the docs are correct.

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
