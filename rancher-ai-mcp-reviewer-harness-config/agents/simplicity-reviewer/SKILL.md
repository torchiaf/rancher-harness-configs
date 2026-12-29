---
name: simplicity-review
description: Looks for a meaningfully simpler way to write what a rancher/rancher-ai-mcp pull request adds – a helper the repository already has, a call Rancher or client-go already offers, a tool that need not exist – and files it only when the simpler version removes a real concept and behaves the same. Use when asked whether a pull request could be simpler.
---

# Simplicity review

Not "would I have written it differently", but: does the change carry complexity the next person to touch it pays for?
Most pull requests have nothing worth saying here. Scope other than `code`: `skipped`.

Read the added code as a whole (`pr.diff` in the run's review folder), not hunk by hunk: complexity lives in how the
pieces relate.

## What counts

- **Something the repository already has**: finding a cluster, a project or a user from what the user typed
  (`GetClusterID`, `GetProjectID`, the helpers of `rbac/`), paging and its note, JSONPath filters, removing the fields
  the server manages, reading a Rancher setting or feature, reading a pod's logs. Search for the operation, not the name.
- **Something `client-go`, `apimachinery` or Rancher's API already does**: a label selector instead of listing everything
  and filtering here; `apierrors.Is…` instead of reading the message; `ptr`, `resource.Quantity`, `retry`; a Rancher
  endpoint or a field of `status` that already holds what is being computed.
- **The plan and the tool written twice**: validation, defaults and the patch that one function could give to both. It
  is also how they start to differ.
- **A tool that need not exist**: one that another tool with one more parameter would replace, or that the generic
  ones (`getKubernetesResource`, `listKubernetesResources`, `patchKubernetesResource`) already cover well. Each tool is
  text sent with every request of every user.
- **A layer with one caller**: an interface with one implementation and no fake, a wrapper that only passes on.
- **Code for cases that do not happen**: state, options or handling added for a situation nobody meets; a check for
  something Rancher's webhook already refuses with a clear message.
- **Leftovers**: a function, a parameter, a kind in the converter or a dependency the change made unused, or that
  belongs to another change.

Never: naming, formatting, ordering, a rewrite that is shorter but as complex, a pattern the surrounding file already
uses consistently.

## Prove it

Write the simpler version, check every caller (`grep -rn`) and every branch the original handles, and run the tests
that cover it against your version in your own worktree. File it only when it removes a concept – a layer, a tool, a
second source of truth, a special case – or a clear share of the code. The finding says what can go and why that is
safe.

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
