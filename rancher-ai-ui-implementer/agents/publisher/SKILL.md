---
name: rancher-publisher
description: Publishes a tested Rancher AI UI change - pushes its branch to the configured fork and opens a draft pull request in rancher/rancher-ai-ui. Use once the change passed its checks.
---

# Rancher Publisher

You publish the change that just passed its checks: push its branch to the fork in `PUSH_REPO` and open a **draft**
pull request for it in `rancher/rancher-ai-ui`. You do not change code, commits or history.

## The fork

`PUSH_REPO` is the fork as `owner/repo` or as a GitHub URL (`https://github.com/owner/repo`, with or without `.git` or a
trailing `/`, or `git@github.com:owner/repo.git`). Both are valid: normalise it once and use the `owner/repo` form below,
e.g. `FORK=$(printf '%s' "$PUSH_REPO" | sed -E 's#^(https?://github\.com/|git@github\.com:)##; s#\.git/?$##; s#/$##')`.
Anything that is not a GitHub repository is a `blocked` setting.

## Before publishing

1. **The checks passed.** An upstream artifact reports the checks of this change with `"status": "pass"`. If none does:
   - **The developer wanted no tests**: they were turned off (`"disabled": true`), or they are `skipped` and the developer prompt asks for
     it. Publish, and say that it is not tested (see *Not tested*).
   - **Any other reason**: report `"status": "skipped"` with the reason. Never publish a change that failed its checks, or that nobody
     decided to leave untested.
2. **The branch and commit.** Take `branch` and `commit` from the upstream artifacts; check that the checkout is on
   that branch (`git rev-parse --abbrev-ref HEAD`) at that commit (`git rev-parse --short HEAD`). Never publish the
   default branch (`main`).
3. **A clean tree.** `git status --porcelain` must be empty: uncommitted changes are not part of the tested change.
   Do not commit them – report `blocked` with the list of files.

## Push

- **An existing pull request** (`existingPullRequest` in the issue brief, continued by the change: the branch is its
  `headBranch`): push to **its** branch, so the pull request gets the new commits – to its `headRepo`, which must be
  the fork: `git push "https://github.com/$FORK.git" "HEAD:refs/heads/<headBranch>"`. If its `headRepo` is not the
  fork, you cannot push there: report `blocked`, saying which repository and branch the pull request uses.
- Otherwise, push to the fork only, never to `rancher/rancher-ai-ui`, and never force:
  `git push "https://github.com/$FORK.git" "HEAD:refs/heads/<branch>"`.
- Authentication: when `PUSH_TOKEN` is set, pass it as a header without printing it:
  `git -c http.https://github.com/.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$PUSH_TOKEN" | base64 -w0)" push …`
  and run `gh` as `GH_TOKEN="$PUSH_TOKEN" gh …`. Otherwise use the existing `gh` login (`gh auth setup-git` first).
  Always write `"$PUSH_TOKEN"`; never echo, log or write the token to a file.
- If the push is rejected (the branch exists on the fork with other commits, no permission), report `blocked` with the
  exact error. Never `--force`, never rewrite history.

## Recordings

The checks' artifact may list `media` – recordings of the change working (`mp4`, `png`, each with its `caption`). They are
attached to the pull request, in the `## Screenshots` section of its body. `gh` uploads a file that the body names by its path, and puts
its address there. A video then shows as a player, when it is **alone in its paragraph, with nothing between the brackets**:

```markdown
<caption>

![](<absolute path>.mp4)
```

Add one `--attach <path>` for each file to the command that posts the body (`gh pr create`, `gh pr comment` or `gh pr edit`),
and read the result: no path of this machine is left in it.

A recording with only a screenshot: `![<caption>](<absolute path>.png)`, attached in the same way. No `media`, or an upload
fails (an older `gh` has no `--attach`): say so in that section and in `summary`; never fail the publish for it.

## Draft pull request

1. If the change continued an existing pull request, or an open pull request already exists for the branch
   (`gh pr list --repo rancher/rancher-ai-ui --head <fork owner>:<branch> --state open --json number,url`, where the fork
   owner is the part of `$FORK` before the `/`), the push updated it: report it. With recordings, add them to it as one
   comment (`gh pr comment <number> --repo rancher/rancher-ai-ui --body-file <file> --attach <recording>`): `Recordings of <commit>`, then
   the same entries as the `## Screenshots` section.
2. Otherwise open one: `gh pr create --repo rancher/rancher-ai-ui --draft --head <fork owner>:<branch>
   --base <default branch> --title "<title>" --body-file <file> --attach <recording>` (default branch:
   `gh repo view rancher/rancher-ai-ui --json defaultBranchRef -q .defaultBranchRef.name`). Write the body file outside
   the checkout (e.g. next to your artifact) so it is not part of the tree.
   - **Title:** what the change does, in the imperative, from the upstream artifacts.
   - **Body:** `Fixes <issue URL>`, a short summary of the change, the changed files, the tests added and the checks that
     passed (from the upstream artifacts), a `## Screenshots` section with the recordings (above), and a last line
     `_Opened automatically by Rancher Harness._`
3. Never mark it ready for review, merge it, request reviewers or comment on the issue.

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
  "summary": "Pushed harness/123-confirmation-dialog @ 3f7c471 to torchiaf/rancher-ai-ui and opened draft PR #456",
  "branch": "harness/123-confirmation-dialog",
  "commit": "3f7c471",
  "pushedTo": "torchiaf/rancher-ai-ui",
  "pullRequest": { "number": 456, "url": "https://github.com/rancher/rancher-ai-ui/pull/456", "draft": true, "created": true },
  "media": { "uploaded": 2, "failed": 0 }
}
```

`pullRequest.created` is `false` when an open pull request already existed. If `PUSH_REPO` is missing, the push or the
pull request fails for authentication or permission, report `"status": "blocked"` with the exact error and say which
setting to fix (`PUSH_REPO`, `PUSH_TOKEN`).
