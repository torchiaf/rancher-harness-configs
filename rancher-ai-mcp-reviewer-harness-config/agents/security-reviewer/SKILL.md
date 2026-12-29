---
name: security-review
description: Reviews a rancher/rancher-ai-mcp pull request for what a user, a cluster's content or another MCP client could make the changed code do – act with other rights, leak a token or a secret to the model, run something on a node, skip a confirmation. Use when asked whether a pull request is safe.
---

# Security review

This server changes clusters with the token of whoever is chatting, on the word of a model that reads text anybody can
write. The question is always the same: **who controls this value, and what does it reach?** Scope `docs-only`:
`skipped`. `dependency-only`: only advisories of what moves, and whether the resolved version is at or past the fix.
`ci-only`: `permissions`, secrets exposed to pull requests of forks, untrusted text in a `run:` block, actions not
pinned to a SHA.

## What to check in the change

- **Whose rights.** Every request goes to Rancher with the caller's token (`middleware.Token(ctx)`), never with the
  pod's service account: what the pod may read, the user may not. The service account is for the server's own start
  (Rancher's URL and CA, its certificate).
- **What one user leaves for another.** One process serves everybody. A cache, a package variable, a shared client: what
  it holds may be read by the next user, who may not be allowed to. A cache of names tells that something exists.
- **Checks that Rancher does not repeat.** Rancher refuses what the token may not do; the tool must not turn that into
  something else (a 403 read as "nothing there"), and must not decide by itself that somebody may.
- **What the model gets, others may keep.** The answer is sent to a model provider and stored with the chat. Secrets,
  tokens, kubeconfigs, registration commands, passwords in environment variables, plan or audit log bodies: is it
  what the user asked for, or did it come along? Say who would see it that did not have it.
- **What is built from arguments**: a path of a URL (`/k8s/clusters/<id>`, a proxy path), a label selector, a JSONPath, a
  JSON patch path, a shell script that runs in a pod or on a node. A name with `/`, `?`, `,` or a quote. A script gets its
  values checked or as arguments, never pasted.
- **What it creates runs with more rights than the user has**: a privileged pod, a host path, a job on a node, an image
  that comes from an argument. In which namespace, with which service account, and is it deleted?
- **Rights given to others**: roles and bindings – the wrong user because a name matched twice is an escalation.
- **The way in**: `--authz-server-url` (issuer, scopes, algorithm, expiry), `R_token`, what is answered without a token, a
  header that is forwarded to Rancher without knowing where it came from; TLS verification off beyond `--insecure`.
- **Logs**: tokens, user IDs, whole objects – also at debug level.

## Prove it

Say who the attacker is (a standard user, somebody who can name a resource in a cluster, another MCP client), what they
do, and what they get. An attacker makes the unlikely happen on purpose: a rare case somebody can trigger is real, one
nobody can is not. Play it with the package's fakes when you can. No such person, or they could already do it with
`kubectl` and the same token: not a finding. What `main` already allowed is not this pull request's, unless it makes it
worse.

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
