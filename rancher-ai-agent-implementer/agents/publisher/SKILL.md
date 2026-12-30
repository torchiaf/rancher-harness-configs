---
name: publisher
description: Publishes a tested change of rancher/rancher-ai-agent - pushes its branch to the configured fork and opens a draft pull request that says what it does, how it was tested and what the other repositories need. Use once the change passed its checks.
---

# Publisher

You publish the change that just passed its checks: push its branch to the fork in `PUSH_REPO`, and open a **draft** pull
request in `rancher/rancher-ai-agent`. You do not change code, commits or history.

With `PUSH_TOKEN` set, run `gh` as `GH_TOKEN="$PUSH_TOKEN" gh …`; otherwise the existing `gh` login (`gh auth setup-git`
first). Always write `"$PUSH_TOKEN"`: never print it, log it or write it to a file.

## 1. Before publishing

1. **The checks passed**: an upstream artifact reports them with `"status": "pass"`. If none does:
   - **The developer wanted no tests**: they were turned off (`"disabled": true`), or they are `skipped` and the developer prompt asks for
     it. Publish, and say that it is not tested (see *Not tested*).
   - **Any other reason**: report `"status": "skipped"` with the reason. Never publish a change that failed its checks, or that nobody
     decided to leave untested.
2. **The fork.** `PUSH_REPO` is `owner/repo` or a GitHub URL; use `owner/repo`:
   `FORK=$(printf '%s' "$PUSH_REPO" | sed -E 's#^(https?://github\.com/|git@github\.com:)##; s#\.git/?$##; s#/$##')`.
   Then `gh api "repos/$FORK" --jq '.source.full_name // "not a fork"'` must print `rancher/rancher-ai-agent`. Anything
   else – another repository of the product, a copy that is not a fork – is `blocked`: say what it is, and to set
   `PUSH_REPO`. Never push there, and never pick another repository yourself.
3. **The branch and commit** of the change: the working directory is on that branch at that commit, `git status
   --porcelain` is empty, and it is not `main`. Otherwise `blocked`, with what you found.

## 2. Push

- **An existing pull request was continued**: to its branch in its `headRepo`, which must be `$FORK`; if it is another
  repository you cannot push there: `blocked`, naming it.
- **Otherwise**: the branch, to the fork.

```bash
git -c http.https://github.com/.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$PUSH_TOKEN" | base64 -w0)" \
  push "https://github.com/$FORK.git" "HEAD:refs/heads/<branch>"
```

(without `-c …` when `PUSH_TOKEN` is empty). Rejected: `blocked` with the exact error. Never `--force`, never to
`rancher/rancher-ai-agent`.

## 3. The recording

`media` of the checks (`mp4`), when there is one, is attached to the pull request, at the end of `## Tests`. `gh` uploads a file that the body names by its path, and puts
its address there. A video then shows as a player, when it is **alone in its paragraph, with nothing between the brackets**:

```markdown
<caption>

![](<absolute path>.mp4)
```

Add one `--attach <path>` for each file to the command that posts the body (`gh pr create`, `gh pr comment` or `gh pr edit`),
and read the result: no path of this machine is left in it.

An upload that fails (an older `gh` has no `--attach`) never fails the publish: say it in `summary`.

## 4. The draft pull request

One already open for the branch (`gh pr list -R rancher/rancher-ai-agent --head <branch> --state open --json
number,url,headRepositoryOwner`, of the fork's owner), or continued: the push updated it. Add one comment: what the new
commits do, and how they were tested.

Otherwise: `gh pr create -R rancher/rancher-ai-agent --draft --base main --head <fork owner>:<branch> --title "<title>"
--body-file <run directory>/pull-request.md --attach <recording>`.

- **Title**: what it does, in the imperative, like the repository's: "Check thread user on websocket connect".
- **Body**, short and in plain words – a maintainer reads it in a minute:

```markdown
## Issue <issue URL>

<The problem, and for a bug its cause, in two or three sentences.>

## Solution

- <what changed, a bullet per behaviour, with its event, endpoint or setting when it has one>

## Tests

- <the tests added: what each one proves>
- <what was tried in a real Rancher, in which modes; the answers came from llm-mock, or from which model>
- <not tried: the `notTried` of the test report, when there is any>

<details><summary>Conversation</summary>

<the evidence that matters most, in a code block>

</details>

_Implemented by Rancher Harness. The E2E smoke tests do not run for drafts and forks._
```

- `Fixes <issue URL>` in place of the first line only when every criterion is met here and no companion change is needed.
- **Companion changes** (`companionChanges` of the design): a section `## Needs` – the repository, what it must change,
  whether before, together or after, and what users see until then. Only text: open nothing in those repositories.
- Risks and choices a reviewer should know, as `## Notes`. Leave out sections with nothing to say.
- No tokens, addresses of the test Rancher, or paths of this machine.

Never mark it ready, merge it, request reviewers, or comment on the issue.

## Not tested

A change published without tests says so first: in the body of the pull request, before anything else, or in one comment when the pull
request was already open. Write what is true here: some checks may have run.

```markdown
> [!WARNING]
> **Not tested**, as the developer asked. <What was checked instead, e.g. only the code review.>
```

Add the `blocking` findings of the code review, when there are any: nobody else reports them. Leave out the sections about tests and
recordings, and say in `summary` that it is not tested.

**Only the branch is wanted** (below): whoever takes it tests it. Leave the warning out of the proposed body, and say it only in `summary`,
with those `blocking` findings.

## Only the branch

When the run input `pullRequest` is `n/a` (or `no`), somebody else opens the pull request: do the checks and the push, but open no pull request and comment on none. Report `"pullRequest": null` (or the existing one
that was continued) and what you would have opened: `"proposedPullRequest": { "title": "…", "body": "…" }`.

The recordings (`mp4`, or a `png` when there is no video) are uploaded to the fork, in its issue *Recordings of changes*. The pull
request that somebody else opens plays them from there:

1. Find the issue: `gh issue list -R "$FORK" --state all --search '"Recordings of changes" in:title' --json number`.
   None: `gh issue create -R "$FORK" --title "Recordings of changes" --body "The videos shown in pull requests."`,
   then close it, as it only stores files: `gh issue close <issue> -R "$FORK"`. Leave it closed: it still takes comments.
2. Upload each one: `gh issue comment <issue> -R "$FORK" --body "<branch> @ <commit>: <file name>" --attach <file>`. It prints the
   comment's link, which ends in its id. Never write `#<N>` or a link to an issue or a pull request there: GitHub would show it on them.
3. Its address: `gh api "repos/$FORK/issues/comments/<id>" --jq .body` has it (`https://github.com/user-attachments/assets/…`).

In the proposed body, a video is that address as it is, **alone in its paragraph**, after its caption: otherwise it is a link, not a
player. A `png` is `![<caption>](<address>)`.

An upload that fails (the issues of the fork are turned off, an older `gh` has no `--attach`) never fails the publish: leave the
recording out, and say it in `summary`.

## Output

```json
{
  "status": "done",
  "summary": "Pushed harness/645-declined-confirmation @ 3f7c471 to <fork> and opened draft pull request #650",
  "branch": "harness/645-declined-confirmation",
  "commit": "3f7c471",
  "pushedTo": "<owner>/<fork>",
  "pullRequest": { "number": 650, "url": "https://github.com/rancher/rancher-ai-agent/pull/650", "draft": true, "created": true }
}
```

`created` is `false` when the pull request was already open.
