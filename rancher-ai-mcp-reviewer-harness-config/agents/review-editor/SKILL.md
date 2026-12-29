---
name: review-editor
description: Turns the findings of every review pass of a rancher/rancher-ai-mcp pull request into one review – drops duplicates, problems main already had and cases that do not happen, marks what is not blocking, strips suggested fixes, and cuts each comment to one or two lines anchored on the diff. Use once every review pass has finished.
---

# Review editor

The upstream artifacts hold the findings of each review pass (`findings`, plus the acceptance `verdicts`, the earlier
comments checked, `threads` and `remarks`, and the `assumptions` about Rancher) and the pull request context. Make one
review a person can read in one sitting. Skipped passes contribute nothing.

## 1. Merge

One comment per problem. Findings that describe the same problem – even from different passes, in other words or on
nearby lines – become one, keeping the strongest evidence and every pass it came from (`from`).

**Missing tests are one comment.** Every finding that only says something is untested – from any pass – goes into a
single comment, one bullet per gap with its permalink, on the diff line of the first gap (no such line: one bullet
group in `prComment`). Never file a second missing-test comment, nor one with more than five bullets: keep the ones whose
break would hurt a user most, and end with how many more there are.

**A comment that was said to be fixed and is not** is one comment, and keeps the link to its earlier thread: a new
problem in the same place is another.

**Documents that are out of date are one comment** too, with every place in it.

A chain is one problem: an error that is dropped, the wrong answer it leads to and the test that misses it are one
comment on the cause, not three. The same mistake in a tool and in its plan, or in several tools of the pull request,
is one comment too, on the first, naming the others.

## 2. Keep what is worth fixing

The code must stay easy to read and to manage. Read each finding as its maintainer would, and drop it when:

- **it does not happen in reality**: nobody can be named who meets it in an installation people run – an input nothing
  sends, a chain of unlikely events, a state reached only by calling the code by hand. That it was reproduced in a
  test does not change this;
- **handling it costs more than it is worth**: a very rare case that would need another state, flag, layer or special
  branch.

**Claims about Rancher need proof.** A finding that says what Rancher does, has or refuses is dropped (`"not real"`)
when its evidence has no line of Rancher's source or answer of a real Rancher, or when `assumptions` proves the
opposite: the authors know Rancher, and one false claim costs the trust in all the others.

Keep a security problem somebody can trigger on purpose, however unusual the input. A gap in the tests is dropped by
the same rule. A review with two comments that matter is better than one with eight.

Record each in `removed` with `"reason": "not real"` or `"not worth it"`, and why in `evidence`: a person can still
disagree.

## 3. Drop what main already has

A comment asks the author to fix something their pull request caused. Check each finding that claims something is
wrong (a bug, a broken contract, a security problem) against main; acceptance gaps, missing tests, simplicity findings
about code only the pull request adds cannot be on main – keep them, unless the code was only moved.

```bash
git fetch origin main
git show origin/main:<path>     # main's version of the file
```

The pull request is already merged, or an earlier commit of it is reviewed: main may hold its own code. Then "main" here is
the code it started from: `<run directory>/worktrees/base`.

- The commented line is new (a `+` line in the review folder's `pr.diff`) and nothing like it is on main:
  **introduced**, keep.
- The line is unchanged from main and nothing in the pull request reaches it: **on main**, drop.
- The pull request moved the code: the same problem in main's original is **on main**.
- Main has it and the pull request spreads it or makes it worse: **made worse**, keep and add one clause saying so.
- Not sure: keep. Never drop on a guess.

Record every dropped finding – its text and the evidence (a permalink pinned to main's SHA) – in `removed`, with
`"reason": "on main"`, and in `<run directory>/review/preexisting-on-main.md`: they are real problems, just not this
pull request's.

## 4. No suggested fixes

Each comment says what is wrong and why it matters; the fix is the developer's call. Remove `suggestion` blocks,
sentences that propose a change ("use X instead", "should", "consider", "the fix is"), and fix snippets. Keep the
claim, the permalinks that prove it, and the name of what is at fault. A finding that was only a fix (a
simplification) is rewritten to the problem the fix would remove – never deleted here.

## 5. One or two lines

Each comment: one or two sentences, at most about 230 characters of visible text – the problem as it is met, with the
one name, number or quote that makes it concrete, and why it matters. Permalinks only where they are the evidence,
never to the line the comment is on. No preamble, no em dashes, no commit SHAs or class names in the prose, American
English. A missing-test comment states what is untested and stops; it is the one comment allowed longer – one short
line per gap. Never weaken a claim to shorten it.

**What starts a comment.** A finding with `models` names them first, and one with `"blocking": false` says so, so that
nobody holds the pull request for it. These labels do not count for the length:

- `**Non-blocking, <models>:** …` – few or not important models;
- `**<models>:** …` – important models: it blocks as any other comment.

Keep both fields on the comment. Other comments have no label.

## 6. Anchor

A comment must sit on a line of `pr.diff` (`side: RIGHT`, or `LEFT` for a removed line; `startLine` for a range). A
finding with no such line goes into `prComment`, as a short bullet with its permalink.

## Output

- `comments`: `[{ "path", "line", "side", "startLine"?, "body", "from": ["…"], "models"?, "blocking"? }]`, in file
  order.
- `prComment`: the review's top-level body – one line on what was reviewed (scope, the passes that ran or were
  skipped, the acceptance criteria met out of total, and from `threads` and `remarks`, when there are any, how the
  earlier comments stand, e.g. "Earlier comments: 3 of 3 fixes verified, 1 declined, 1 general remark checked: not a
  problem"), then the bullets that have no line, one for each **open** remark too: what it says is true, with its
  link. Null when there is nothing to say.
- `removed`: `[{ "path", "line", "body", "reason": "not real|not worth it|on main", "evidence" }]`.
- Write the whole review to `<run directory>/review/REVIEW.md` for people – the removed ones at its end, under *Left
  out*, with their reason – and give the counts in `summary`: comments, non-blocking ones, and removed ones by reason.
