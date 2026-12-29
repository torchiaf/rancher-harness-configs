---
name: tool-design-review
description: Reviews the tools a rancher/rancher-ai-mcp pull request adds or changes the way the model meets them – names, descriptions, parameters and their schema, defaults and limits, the size and the wording of answers and errors – and files what makes the model pick the wrong tool, pass a wrong argument, misread an answer or waste tokens. Use when a change touches a tool.
---

# Tool design review

The user of this code is a language model. It knows a tool only by its name, description and parameters, and Rancher
only by what the tool answers. Read what the model **receives**, not the code that builds it.

Applies when the diff changes a tool: its registration, its parameters, its answer or its errors. Otherwise, and for a
scope other than `code`: `skipped`.

## 1. See it as the model does

```bash
export PATH="$HOME/.local/bin:$PATH"
node <mcp-tools.ts> list --against <run directory>/worktrees/base      # what is new or changed, its size, what looks wrong
node <mcp-tools.ts> list <tool> --json                                 # the exact definition
```

The lines with `!` are hints, not findings: a schema this library sends in the same shape for a tool of `main` works
today. Then take the sentences a user would say – the pull request's description and its issue usually have some – and
for each, with only the tool list of its toolset in front of you: which tool, which arguments? Where you hesitate, the
model does too.

## 2. What to look for

**Choosing it**

- **Two tools for the same sentence.** The description says when to use this one, and when the other. A new tool that
  overlaps with an old one may need a word in the old one's.
- **Said twice.** Every tool of a toolset is sent with every request, used or not. The description says what the tool is
  for; what a parameter is belongs to the parameter. Neither repeats the other, nor explains the implementation, nor
  lists what the model knows. Give the numbers `list` prints.
- **The toolset** (`_meta.toolset`) is the one of the agent that needs it: `rancher`, `fleet`, `provisioning`.

**Calling it**

- **Optional is optional**: `omitempty`, and what happens when it is left out – otherwise the model asks the user, or
  makes something up. A default the model cannot guess (a namespace, a limit) is written.
- **It passes what the user said**: a display name, "the prod cluster", a login name. An ID the model does not have costs
  another call, or an invention. When only an ID works, the parameter says which tool gives it.
- **A value out of range is an error that names the range.** Lowered in silence, the model believes it got what it
  asked for: it reports 500 entries as all of them.
- **The schema is accepted by the providers**: no boolean schema, no list of types, every array with `items`, an object
  with `properties` also when there is none. Flags that depend on each other, or free text where there are four values
  (an enum), are guesses.

**Reading the answer**

- **Only what helps to answer.** Whole objects where a few fields would do, server fields, the same data twice, text
  meant for people. Think of a large installation: 300 clusters, 5,000 pods, 1,000 users. A list has a limit, and says
  how many there are and how to get the next ones.
- **It cannot be misread.** Units, time zones, what a missing value means, "none" against "could not be read", a
  total that covers only this page. A number with no name beside it will be told to the user wrongly.
- **An error tells what to do next**: which argument, which values are valid, "not found" with what was looked for. A
  Go error chain or `unauthorized` from the third call inside helps nobody.
- **What the tool learned that the model needs for the next step** is there: the name that was generated, the namespace.

## 3. What is a finding

A concrete sentence of a user and what goes wrong with it: "for 'show me the last 1000 audit entries' it returns 500
and says nothing". For size: the tokens, before and after, and what can go. A wording you would have chosen is not a
finding; a wording that leads to the wrong tool or argument is – quote it.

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
