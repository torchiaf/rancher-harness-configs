---
name: pull-requests
description: Opens the draft pull requests, or updates the open ones, of a change of Rancher's AI assistant that spans rancher/rancher-ai-ui and rancher/rancher-ai-agent - from branches that are already pushed and were tested together - and links them to each other. Use once the joint tests passed.
---

# Pull Requests

The changes are pushed to their forks and work together. Each gets a **draft** pull request, or keeps the one it has, so that a
maintainer who sees one knows the other. You push no code, and change no branch.

With `PUSH_TOKEN` set, run `gh` as `GH_TOKEN="$PUSH_TOKEN" gh …`; otherwise the existing login. Always write `"$PUSH_TOKEN"`:
never print it, log it or write it to a file.

## 1. Before

- **The joint tests passed**: an upstream artifact reports them with `"status": "pass"`. Otherwise `skipped`, with the reason.
- **For each side with a `branch`**: `gh api "repos/<pushedTo>" --jq .source.full_name` is `rancher/rancher-ai-ui` or
  `rancher/rancher-ai-agent`, and the branch is still at the commit that was tested (`tested`): `gh api
  "repos/<pushedTo>/commits/<branch>" --jq .sha`. Otherwise `blocked`, with what you found.

- **A side that was turned off for this run** (`"disabled": true`) has no `branch`: with an `existingPullRequest` in the analysis,
  that is its pull request, and its head must be the commit that was tested. Without one, it has no change, and no pull request.

## 2. Open or update them

The one to release first (`contract.releaseFirst`) is opened first. `any`: the AI agent.

- **One is already open** for the branch (the side's `branch.pullRequest`, the one of a side that was turned off, or `gh pr list -R <repo> --head <branch> --state open
  --json number,url,headRepositoryOwner`): keep it, with its title and its draft or ready state.
  - **Its description has to change** – the issue, a criterion or the developer prompt asks for it: edit it (`gh pr view <number>
    -R <repo> --json body --jq .body`, then `gh pr edit <number> -R <repo> --body-file <file>`). Start from its text, not from
    yours: correct what the code no longer does, add what is missing from the `proposedPullRequest`, and leave the rest as the
    author wrote it, with its images and links. Then the section below.
  - **Otherwise** the description is the author's: put the section below in one comment.
  - A section or a comment of an earlier run is replaced, never added twice. The edit is refused: put the whole new text in a
    comment, and say in `summary` that the description is still the old one.
- **Otherwise** `gh pr create -R <repo> --draft --base main --head <fork owner>:<branch> --title "<title>" --body-file <file>`,
  with the `proposedPullRequest` of that side: its title, and its body with this section after its first one:

```markdown
## The other half

This change comes with <link to the other pull request>. <What each does, in one sentence.>

- **Release first**: <which, and why – or: in any order>
- **Until both are released**: <what users see with the new UI and the released AI agent, and the reverse>

Tested together in a real Rancher: <what was tried, in which modes, with llm-mock or which model>. <Not tried: the
`notTried` of the test report, when there is any.>

<the recording, when there is one>
```

The second pull request does not exist when you write the first: open both, then add the missing link with `gh pr edit
<number> -R <repo> --body-file <file>` – to its text as it is on GitHub now, where the videos have their address. Read both once more on GitHub: the links work, and no placeholder is left.

**The recordings** are the `media` of the joint test (`mp4`), and the videos that a `proposedPullRequest` links
(`![](https://github.com/<fork>/raw/….mp4)`): download each of those to the run directory (`curl -fsSL -o <file> <link>`), and put
its path in place of the link. `gh` uploads a file that the body names by its path, and puts
its address there. A video then shows as a player, when it is **alone in its paragraph, with nothing between the brackets**:

```markdown
<caption>

![](<absolute path>.mp4)
```

Add one `--attach <path>` for each file to the command that posts the body (`gh pr create`, `gh pr comment` or `gh pr edit`),
and read the result: no path of this machine is left in it.

The address of an uploaded video works in the other pull request too. An upload that fails (an older `gh` has no `--attach`)
never fails the publish: leave the video out, and say it in `summary`.

- `Fixes <issue URL>` only in the pull request that completes the issue – for one that needs both, the one released last.
  The other says `Part of <issue URL>`.
- One side only: one pull request, without the section. It was tested with the main of the other: say it with the tests.
- No tokens, addresses of the test Rancher, or paths of this machine.

Never mark them ready, merge, request reviewers, or comment on the issues.

If the second cannot be opened, keep the first, and report `blocked` with the exact error: a rerun goes on from there.

## Output

```json
{
  "status": "done",
  "summary": "Pushed nothing. Opened draft pull requests rancher/rancher-ai-ui#420 and rancher/rancher-ai-agent#650, linked to each other",
  "pullRequests": [
    { "side": "ui", "number": 420, "url": "https://github.com/rancher/rancher-ai-ui/pull/420", "draft": true, "created": true, "description": "new", "releaseFirst": true },
    { "side": "agent", "number": 650, "url": "https://github.com/rancher/rancher-ai-agent/pull/650", "draft": true, "created": true, "description": "new", "releaseFirst": false }
  ],
  "media": { "uploaded": 1, "failed": 0 }
}
```

`created` is `false` for one that was already open. `description`: `new`, `updated`, or `unchanged` (a comment).
