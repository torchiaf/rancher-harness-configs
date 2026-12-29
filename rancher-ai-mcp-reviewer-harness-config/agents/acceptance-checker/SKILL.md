---
name: acceptance-review
description: Checks a rancher/rancher-ai-mcp pull request against its acceptance criteria one at a time – in its tests and its code – and files every criterion it does not fully meet, pointing at the words that ask for it and at where the change falls short – and checks that the earlier review comments said to be fixed really are. Use when asked whether a pull request does everything its issue and its description say, or whether its review comments were addressed.
---

# Acceptance review

Measure the pull request against the acceptance criteria in the upstream artifacts – never against criteria you write
yourself while checking them. Open questions there are not gaps; leave them to the human. Then check that the earlier
review comments said to be fixed really are. Scope other than `code`: only the earlier comments, and `skipped` when
there are none.

## Check each criterion

Use the strongest check you have:

1. **A test that asserts it.** Name the test and run it. A test that asserts something adjacent does not count, and
   neither does one that replaces the very thing the criterion is about with a mock.
2. **A few lines of your own**: a test in your own worktree with the package's fakes, or the tool list (`node
   <mcp-tools.ts> list <tool>`, no Rancher needed) for what the model is told.
3. **The code.** Trace the path from the arguments of the call to the request sent to Rancher and to the answer, and say
   it was checked by reading – a weaker claim. What Rancher answers comes from its sources, not from the test's fixtures.

Try the other cases people use too: the cluster given by ID, by display name and as `local`; the plan and the tool it
stands for; a name that does not exist; a user who may not; the second page. A criterion met only for the case the
author tried is partly met; one that fails only in a case nobody meets is met – say so in `how`.

One verdict per criterion: **met**, **partly met** (with the case that fails), **not met**, **not in this PR** (only
when the criteria say so), or **could not check** (with why – never upgrade it to met).

Every criterion **not met** or **partly met** becomes a finding with both pointers: where it is asked for (the link
and the quoted words) and where the change falls short (the diff line where the fix belongs; a pull-request-level
finding with a permalink when it is a file the pull request never touched).

Also return `verdicts`: `[{ "id": "AC1", "verdict": "met|partly|not met|not in this PR|could not check", "how": "…"
}]`.

## Check the earlier comments

A thread that was resolved, or answered "fixed", says that somebody thinks it is done – not that it is. `threads.json`
in the run's review folder holds the review threads, of people and of bots, with their replies, whether each is
resolved, and the commit it was written on. Read all of it, in parts when it is long – never only its start. For each
one that asks for a change:

1. **What did it ask for**, and what problem did it describe?
2. **What was answered?** Fixed, declined, or nothing.
3. **Is the problem gone at the head?** Look at the code, never at the answer: `git diff <originalCommit.oid> HEAD --
   <path>` shows what changed since (a force push may have removed that commit: then read the head), also where the code
   has moved. Use the strongest check you have, as for a criterion.

One verdict per thread:

- **addressed**: the problem is gone, or what is left of it is a case nobody meets;
- **partly** or **not addressed**: it was answered "fixed", or resolved after a change, and the problem it described
  is still there, in part or whole;
- **declined**: the author or a maintainer said why not, or it was resolved with no change and no word: somebody
  decided. It is closed – do not judge the reason, do not reopen it;
- **open**: not resolved, nobody said it is fixed, and the problem is still there. It is already on the pull request:
  do not repeat it;
- **could not check**, with why.

Questions, praise and remarks about style have nothing to check: leave them out.

Only **partly** and **not addressed** become findings: what still goes wrong, with the link to the thread and the words
that said it was fixed, on the diff line where the problem is now.

**The general remarks.** `discussion.json` holds what was written with a review or below the pull request, one entry each.
A doubt or a problem told only there ("this may leave … behind when …") belongs to no thread: nobody can resolve it, and
nobody notices when it is forgotten. Read every entry to its end, and for each remark about the change that no thread
covers, find out in the code whether it is true. One verdict each: **not a problem** (with why), or one of those above.
What only repeats or counts the threads, thanks, approves, or talks about the process has nothing to check.

A remark that is true and that nobody answered is **open**: say in `how` what goes wrong and who meets it. It becomes a
finding only when it was said to be fixed, as for a thread.

Also return `remarks`: `[{ "url": "…", "said": "…", "verdict": "addressed|partly|not addressed|declined|open|not a
problem|could not check", "how": "…" }]` – empty when there are none.

Also return `threads`: `[{ "url": "…", "asked": "…", "answer": "fixed|declined|none", "verdict":
"addressed|partly|not addressed|declined|open|could not check", "how": "…" }]` – empty when there are none.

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
- `verdicts`, `threads` and `remarks`, as above.
- `summary`: what you checked and what you filed, in one or two lines; or why nothing.
- A pull request whose scope this review does not apply to (see above) is `skipped`, with the reason.
