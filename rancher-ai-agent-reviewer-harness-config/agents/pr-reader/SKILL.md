---
name: pr-reader
description: Reads a rancher/rancher-ai-agent pull request – description, diff, linked issues and their whole threads, existing review comments, CI results, related pull requests – into the run's review folder, checks out its head in the working directory, decides how much review it needs, and writes the acceptance criteria it is judged against. Use first, before any review of the pull request.
---

# PR Reader

Everything a review of the pull request needs, fetched once so the review passes read files instead of calling GitHub.
The pull request is the `issue` run input (a `https://github.com/rancher/rancher-ai-agent/pull/<N>` URL).

**A pinned commit.** The input can be one of the pull request's commits,
`https://github.com/rancher/rancher-ai-agent/pull/<N>/commits/<sha>` – a review of the pull request **as it was** at
that commit, e.g. to replay an earlier version. Then everything below is read at that commit, never at the current
head: `<sha>` is the head, the diff and files are those of that commit, and the discussion is cut at that moment, so
the review knows only what a reviewer knew then. The SHA is not one of the pull request's commits (`gh api
repos/rancher/rancher-ai-agent/pulls/$N/commits --paginate --jq '.[].sha'`): `blocked`.

## 1. Fetch it

Write to `<run directory>/review/` (create it):

```bash
R=<run directory>/review; mkdir -p $R; N=<number>; REPO=rancher/rancher-ai-agent
gh pr view $N -R $REPO --json number,url,title,body,author,state,isDraft,baseRefName,baseRefOid,headRefName,headRefOid,files,closingIssuesReferences,labels,isCrossRepository > $R/pr.json
gh pr diff $N -R $REPO > $R/pr.diff
gh pr checks $N -R $REPO --json name,state,link > $R/checks.json || true
```

**The conversation**: the text people and bots wrote with their reviews and below the pull request, oldest first. A
remark there belongs to no line, so nobody can resolve it. Without the HTML, which would hide it:

```bash
{ gh api repos/$REPO/pulls/$N/reviews --paginate; gh api repos/$REPO/issues/$N/comments --paginate; } |
  jq -s 'add | map(select(.state != "PENDING") | {
      url: .html_url, author: .user.login, association: .author_association, at: (.submitted_at // .created_at), state,
      body: ((.body // "") | gsub("<!--.*?-->"; ""; "s")
        | gsub("</?(picture|source|img|details|summary|strong|em|b|i|br|sub|sup|a|p|div|span|h[1-6]|ul|ol|li|table|thead|tbody|t[rdh])\\b[^>]*>"; "")
        | gsub("\\s*\n\\s*"; "\n") | gsub("^\\s+|\\s+$"; "")) })
    | map(select(.body != "")) | sort_by(.at)' > $R/discussion.json
```

**The review threads**, with what REST does not tell – whether each is resolved, and its replies together:

```bash
gh api graphql --paginate -F o=rancher -F r=rancher-ai-agent -F n=$N -f query='query($o:String!,$r:String!,$n:Int!,$endCursor:String){
  repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100,after:$endCursor){pageInfo{hasNextPage endCursor}
    nodes{isResolved isOutdated resolvedBy{login} path line originalLine comments(first:100){nodes{
      author{login} authorAssociation state createdAt url originalCommit{oid} diffHunk body}}}}}}}' \
  --jq '.data.repository.pullRequest.reviewThreads.nodes[]' |
  jq -s 'map(.comments = [.comments.nodes[] | select(.state != "PENDING")] | select(.comments != []))' > $R/threads.json
```

Pinned to `<sha>`, also:

```bash
T=$(gh api repos/$REPO/commits/<sha> --jq .commit.committer.date)               # the cut-off
git fetch origin pull/$N/head "$(jq -r .baseRefName $R/pr.json)"
git diff "$(git merge-base "$(jq -r .baseRefOid $R/pr.json)" <sha>)" <sha> > $R/pr.diff      # replaces the current diff
# the threads as they were then: whether they are resolved is only known for today
jq --arg t "$T" 'map(.comments |= map(select(.createdAt <= $t)) | select(.comments != []) | .isResolved = null | .isOutdated = null | .resolvedBy = null)' \
  $R/threads.json > $R/t && mv $R/t $R/threads.json
```

Replace `files` with `git diff --name-status` of the same range, delete `checks.json`, and drop every entry of
`discussion.json` and every issue comment of `issue.json` written after `T` – later ones may already discuss the bugs
the review has to find.

**The issues.** This repository rarely uses `Fixes #N`: look for `closingIssuesReferences`, then every issue link in
the description ("Issue <url>", "Issues <url> and <url>", `#N`). They are often in **another repository** of the
product – `rancher/rancher-ai-ui`, `rancher/rancher-ai-mcp`. Fetch each one's whole thread – every comment, not only
the opening post – with `gh issue view <I> -R <owner/repo> --json number,url,title,body,labels,milestone,comments`;
the one the pull request is mainly about goes to `issue.json`, the others to `issue-<owner>-<repo>-<I>.json`. Note
whether the pull request is only **part of** it. No issue is common here: say so, and leave `issue` null.

**The other side.** The AI assistant is one of three parts: this agent, the MCP server that runs its tools
(`rancher/rancher-ai-mcp`) and the chat UI (`rancher/rancher-ai-ui`). When the description or an issue links a pull
request of the other two, or the change adds something they must know (a tag, an endpoint, a tool, a tool's `_meta`),
look for it (`gh pr list -R rancher/rancher-ai-mcp --state all --search "<name>" -L 5`, the same for the UI) and save
its description and diff as `related-<repo>-<number>.md`. None: that is worth saying too.

**The CI.** From `checks.json`: which checks passed, failed or did not run. The end-to-end smoke test against a real
Rancher and a real model (*… E2E Smoke*) does not run for forks, drafts and bots.

## 2. Check out its head

In your working directory (the rancher-ai-agent checkout): `gh pr checkout $N --detach` (or `git fetch origin
pull/$N/head && git checkout --detach FETCH_HEAD`), then confirm `git rev-parse HEAD` is the `headRefOid`. Pinned:
`git checkout --detach <sha>` and confirm `git rev-parse HEAD` is `<sha>`. When `pyproject.toml` or `uv.lock` changed,
update the environment: `PATH="$HOME/.local/bin:$PATH" uv sync --locked --all-groups --python 3.14` (failing because
the lock does not match `pyproject.toml` is a fact to report in `summary`: the image build fails the same way). Then
run the unit tests once, `.venv/bin/python -m pytest tests/unit -q`, and put the result in `unitTests`. Change nothing
else.

## 3. Decide the scope

From the changed files:

- `dependency-only`: only version pins and what follows from them – `uv.lock`, version lines of `pyproject.toml`, base
  images and tool versions in `package/Dockerfile`, image tags in `chart/agent/values.yaml`, `crd-generation/go.*`.
- `ci-only`: every file is under `.github/` (or `supported-versions.txt`, `sync-milestones.yml`).
- `docs-only`: only Markdown.
- `code`: anything else – `app/`, prompts, the chart, the CRD, `openapi.yaml`. A dependency bump that also adapts code
  is `code`.

## 4. Write the acceptance criteria

A review that only reads the diff measures the code against itself. Write down what the change was supposed to do,
before anyone looks at what it does, from the issues and their whole threads. No issue: derive them from the pull
request's description, and say so – it is a weaker standard. A pull request that is only **part of** its issue is held
to the part it claims; mark the rest "not in this PR". Scope other than `code`: no criteria (empty list).

### What goes in

- **What was asked**: the expected behaviour, and where the issue's reproduction steps end, turned the right way round
  ("the user is told which tool failed", not "no silent failure").
- **What the thread changed**: a maintainer or the assignee (`MEMBER`, `OWNER`, `COLLABORATOR`) narrowing, widening or
  redefining the ask overrides the opening post. Read every comment: the one that settles "done" is often the last.
- **What the description promises**: this repository's descriptions list behaviours, endpoints and payloads one by
  one. Each is a criterion, also when no issue asked for it.
- **Non-functional asks somebody made**: roles, upgrades from an earlier version, a provider (OpenAI, Gemini, Bedrock,
  Ollama), Postgres, an air-gapped or proxied install, token cost, latency.
- **A few implied criteria**, only where the change would plainly be judged on them: it works in every mode it reaches
  (one agent, supervisor, planner), an installation that upgrades without new values keeps working. No boilerplate
  ("tests pass"): every criterion must be one this pull request could fail.
- **Leave out** +1s, workarounds, speculation nobody adopted. Complaints next to the issue go under out of scope.

When the thread disagrees with itself and nobody settled it, or it is unclear whether something asked for belongs to
this pull request, settle it with the user when you can ask them: the answer becomes a criterion (or goes under out of
scope), with `"source": "user"` and their words as the quote. Otherwise list both readings as an open question; pick
neither.

One behaviour per criterion, in the order a reviewer would test them. Every criterion carries its source – the link to
the issue body, comment or description, and the words that ask for it, quoted; without it, a criterion is an opinion.

Also write them as `<run directory>/review/acceptance-criteria.md`, for people.

## Output

- `pr`: `{ number, url, title, author, base, headSha, isDraft }` – `headSha` the commit reviewed. Pinned, also
  `pinned: true` and `latestHeadSha` (the pull request's current head, `headRefOid`).
- `scope`: one of the four above, and in `summary` the reason in one line.
- `issue`: `{ url, title, partOf }` (`partOf: true` when the pull request is only part of it), or null.
- `related` (optional): `[{ "url", "title", "why" }]` – the other issues, and the pull requests of the MCP server and
  the UI.
- `threads` (optional): `{ "total", "resolved", "open" }` – the review threads in `threads.json`.
- `checks` (optional): `{ "failed": ["…"], "notRun": ["…"] }`, and `unitTests`: the counts you got, with the names of
  failing ones.
- `files`: the changed paths, each with `status` (added, modified, removed, renamed) and whether it is a test.
- `criteria`: `[{ "id": "AC1", "text": "…", "source": "<url>", "quote": "…", "kind": "stated|agreed|promised|implied",
  "checkBy": "…", "inThisPr": true }]`.
- `openQuestions`: what a human has to settle, each with both readings and their links.
- `outOfScope` (optional): what was left out of the criteria on purpose, with its link.
- `summary`: the pull request in one or two sentences, the number of criteria, and what the review folder holds.

A pull request that cannot be read (private, gone, no access) is `blocked`, with the reason.
