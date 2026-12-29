---
name: rancher-api-review
description: Checks everything a rancher/rancher-ai-mcp pull request assumes about Rancher and Kubernetes – resources, fields, labels, settings, endpoints, what a write triggers, what the webhook refuses, which kinds of cluster it is true for – in Rancher's own source at the released version, and files each assumption that is false. Use when a change reads or writes Rancher resources.
---

# Rancher API review

The tests of this repository answer with objects their author wrote. When the author is wrong about Rancher, the code
and its test are wrong together and everything is green: only Rancher's source, or a real Rancher, tells. This review
reads the source.

Applies when the diff reads, lists, creates, patches or deletes a resource, calls a Rancher endpoint, or adds a kind.
Otherwise, and for a scope other than `code`: `skipped`.

## 1. List the assumptions

`bash <rancher-sources.sh>` prints the folders of the sources: `RANCHER` and `WEBHOOK` at the released version. From
`pr.diff` in the run's review folder, write down each thing the change takes for granted – one line each, with where the
code relies on it:

- **a resource**: its group, version and plural, namespaced or not, and in which cluster it lives (`local`, or the
  downstream one: `clusters.management.cattle.io` and machines are in `local`, namespaces and pods are not);
- **a field, label or annotation**: its exact path, type, and when it is there;
- **a relation**: how one object points to another (a name, a label, an owner, a namespace built from two IDs);
- **a setting, a feature flag, an HTTP endpoint** with its method, body and answer;
- **a behaviour**: who fills the field in and when, what a controller does after the write, what a value means, what
  is refused;
- **a kind of cluster it is true for**: the local one, imported, custom, provisioned with a node driver, hosted
  (AKS, EKS, GKE), K3k; RKE2 or K3s.

## 2. Check each one

Where to look, in `RANCHER`: `pkg/apis/<group>/<version>/*_types.go` (the fields; the generated CRDs are under
`pkg/crds` and `pkg/generated`), `pkg/controllers/…` (who writes a status and what a change triggers), `pkg/api/steve/…`
and `pkg/api/norman/…` (what an endpoint changes in the answer: fields removed for users without a right, added ones),
`pkg/settings/setting.go`, `pkg/features/feature.go`, `pkg/ext/stores/…` (`ext.cattle.io`), `tests/v2…` (how Rancher's own
tests use it). In `WEBHOOK`: `pkg/resources/<group>/…/validator.go` and `mutator.go`, and `docs.md`, which lists every rule.
A subchart or another project (Fleet, CAPI, K3k, the system agent) has its own repository: read the file with `gh api
repos/<owner>/<repo>/contents/<path>?ref=<tag> -H "Accept: application/vnd.github.raw"`.

For each: **true** (the permalink), **false** (the permalink to what it really is), or **not decided** (what you
looked at). Take care of:

- **Rancher answers through its own proxy**: `/k8s/clusters/<id>` applies the user's rights and may hide or clear
  fields. What an admin sees is not what a user sees.
- **`status` is written later.** A tool that creates something and reads its status at once finds nothing.
- **A write that does nothing.** The request succeeds and a controller ignores it (a generation that did not change,
  a field that another one overrides, a cluster that does not support it). The tool then reports success.
- **What the webhook already refuses** needs no check in the tool; what it silently changes, the tool should not
  report as asked.
- **Versions.** The chart of the agent (`AGENT`, `chart/agent/Chart.yaml`: `catalog.cattle.io/rancher-version`) says which
  Rancher versions this server is installed on. For an assumption that is new or changed in that range, look at `main`
  of rancher/rancher too.

## 3. What is a finding

An assumption that is **false**, with what the user gets because of it. **Not decided** is not a finding: list it in
`assumptions`, a person or a test on a real Rancher can settle it. Correct code that a comment on the pull request calls
wrong is worth one line in `summary`.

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

- `assumptions`: `[{ "what": "…", "where": "pkg/…:42", "verdict": "true|false|not decided", "proof": "<permalink>" }]` – every
  one you listed; "not decided" says in `proof` how to try it on a real Rancher.
- `findings`: `[{ "path": "pkg/toolsets/core/get_nodes.go", "line": 42, "side": "RIGHT", "body": "…", "evidence": "…",
  "models"?: "…", "blocking"?: false }]`. `line` is a line of the diff (`"side": "LEFT"` for a removed one,
  `startLine` for a range); `path` and `line` null for a finding not about a specific line. `body`: what is wrong and
  why it matters, in a few sentences.
- `summary`: what you checked and what you filed, in one or two lines; or why nothing.
- A pull request whose scope this review does not apply to (see above) is `skipped`, with the reason.
