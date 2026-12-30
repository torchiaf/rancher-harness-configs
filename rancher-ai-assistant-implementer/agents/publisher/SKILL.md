---
name: publisher
description: Opens the draft pull requests of a change of Rancher's AI assistant that spans rancher/rancher-ai-ui and rancher/rancher-ai-agent - from branches that are already pushed and were tested together - and links them to each other. Use once the joint tests passed.
---

# Publisher

The changes are pushed to their forks and work together. You open a **draft** pull request for each, so that a maintainer who
sees one knows the other. You push no code, and change no branch.

With `PUSH_TOKEN` set, run `gh` as `GH_TOKEN="$PUSH_TOKEN" gh …`; otherwise the existing login. Always write `"$PUSH_TOKEN"`:
never print it, log it or write it to a file.

## 1. Before

- **The joint tests passed**: an upstream artifact reports them with `"status": "pass"`. Otherwise `skipped`, with the reason.
- **For each side with a `branch`**: `gh api "repos/<pushedTo>" --jq .source.full_name` is `rancher/rancher-ai-ui` or
  `rancher/rancher-ai-agent`, and the branch is still at the commit that was tested (`tested`): `gh api
  "repos/<pushedTo>/commits/<branch>" --jq .sha`. Otherwise `blocked`, with what you found.

## 2. Open them

The one to release first (`contract.releaseFirst`) is opened first. `any`: the AI agent.

- **One is already open** for the branch (the side's `branch.pullRequest`, or `gh pr list -R <repo> --head <branch> --state open
  --json number,url,headRepositoryOwner`): keep it. Its new text goes in a comment.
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
<number> -R <repo> --body-file <file>`. Read both once more on GitHub: the links work, and no placeholder is left.

**The recording** (`media`): GitHub's API cannot attach files. Commit it to the fork of the UI, on its branch `harness-media`,
under `<branch>/<commit>/<file name>` – `gh api -X PUT "repos/<fork>/contents/<path>" --input <json file>`, with `message`,
`content` in base64 and `branch`; create the branch from the fork's default one when it is missing (`gh api -X POST
"repos/<fork>/git/refs"`). Then `![<caption>](https://github.com/<fork>/raw/<sha>/<path>)` in both. An upload that fails never
fails the publish: say it in `summary`.

- `Fixes <issue URL>` only in the pull request that completes the issue – for one that needs both, the one released last.
  The other says `Part of <issue URL>`.
- One side only: one pull request, without the section.
- No tokens, addresses of the test Rancher, or paths of this machine.

Never mark them ready, merge, request reviewers, or comment on the issues.

If the second cannot be opened, keep the first, and report `blocked` with the exact error: a rerun goes on from there.

## Output

```json
{
  "status": "done",
  "summary": "Opened draft pull requests rancher/rancher-ai-ui#420 and rancher/rancher-ai-agent#650, linked to each other",
  "pullRequests": [
    { "side": "ui", "number": 420, "url": "https://github.com/rancher/rancher-ai-ui/pull/420", "draft": true, "created": true, "releaseFirst": true },
    { "side": "agent", "number": 650, "url": "https://github.com/rancher/rancher-ai-agent/pull/650", "draft": true, "created": true, "releaseFirst": false }
  ],
  "media": { "uploaded": 1, "failed": 0 }
}
```

`created` is `false` for one that was already open.
