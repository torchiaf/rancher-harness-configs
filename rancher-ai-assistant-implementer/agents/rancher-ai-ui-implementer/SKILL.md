---
name: rancher-ai-ui-implementer
description: Has the UI side of a change of Rancher's AI assistant implemented by the rancher-ai-ui-implementer harness - starts a run there with a ready brief and contract, follows it, and reports the tested branch. Use when the change of rancher/rancher-ai-ui is described and has to be written.
---

# Rancher AI UI Implementer

The UI side of this change (`rancher/rancher-ai-ui`) is written by another harness, that does only this: it writes and
tests a change there on its own. You give it its work and bring back the result. You write no code, and you do not
correct its work: what is wrong is reported, not repaired.

What to do is in the upstream artifacts: `sides.ui`, with its `action` and `brief`, and the `contract`. Use the bundled
`harness-run.ts` (path under *Bundled tools*); its state file is `<run directory>/subruns/ui.json`, STATE below.

- **`none`**: this side is not needed. Report `skipped`.
- **`keep`**: the change stays as it is. `node <harness-run.ts> result --state STATE`, and report that result again.
- **`run`**: the steps below.

## Run it

1. Start it. Pass the files as they are, never retyped or shortened. KEY is the name of your artifact file without
   `.json`:

   ```bash
   node <harness-run.ts> start --url "$UI_IMPLEMENTER_URL" --state STATE --key KEY --expect rancher-ai-ui-implementer \
     --brief <sides.ui.brief> --contract <contract.file> \
     --input issue=<issue.url of the brief> --input pullRequest=n/a --off issue --off jira \
     --steps "$UI_IMPLEMENTER_STEPS"
   ```

   With `designLinks` in the brief, add `--input designLinks=<url>` for each. With a
   developer prompt in this run, add `--note "<it>"`; what the user wrote to you in the chat of this run goes there too.
   When this prompt says that the agents of the run you start may ask questions, add `--questions`. It is safe to repeat,
   and goes on from an earlier run by itself.
2. Follow it, in the foreground, with the longest timeout your shell tool allows:

   ```bash
   node <harness-run.ts> wait --url "$UI_IMPLEMENTER_URL" --state STATE
   ```

   It returns after 9 minutes at most (`--for <seconds>` for less). Exit code 3 means it is still running: call it again,
   for as long as it takes – a run takes one to three hours. Do nothing else meanwhile.
3. Exit code 4: an agent of that run asks something, and waits. Take the answer from the first that has it:

   - **the contract, the brief and the criteria**;
   - **the other side**, when it is about what that one sends, expects or does. It is being written right now, by a run that
     you can ask without disturbing it. It sees only your question: make it complete, with the sentence of the contract it
     is about.

     ```bash
     node <harness-run.ts> ask --state <run directory>/subruns/agent.json --text "…"
     ```

     Exit code 3: run the command it prints. 5: it cannot tell;
   - **the user**, only when this prompt says that you can ask them.

   Pass it on, and go back to 2: `node <harness-run.ts> answer --url "$UI_IMPLEMENTER_URL" --state STATE --question <id> --text
   "…"`. When none of them has it: `--dismiss` instead of `--text`, and that agent decides.

   **An answer explains the contract, it never changes it.** The contract is wrong, or both sides would have to do something
   it does not say: answer that this cannot be settled now, and to report `blocked` with the sentence that is wrong or
   missing. It is corrected for both before the next round; an agreement between two agents would be known to nobody else.

## Report

What the run says, as it says it. Whether its work is good is what the joint test finds out: do not check its code, its tests
or the harness itself.

- **It passed, with a `branch`**: `"result": "passed"`. Its tests were off (`test` is `skipped` in the result): say so in `summary`, and
  copy into `failures` the blocking findings that its result names.
- **`implement` was off in that run** (`start` said so, and it is `skipped` in the result): it wrote and pushed nothing, and tested
  the pull request as it is. `"implemented": false`, with the result of its tests, and as `branch` the `existingPullRequest` of the
  brief: `pushedTo` is its `headRepo`, `branch` its `headBranch`, `pullRequest` its `number` and `url`, `commit`
  the one the tests name, else its `headSha`. `null` when there is none: the main of that side is used.
- **It passed, without a `branch`**: it pushed nothing, so there is nothing to test. `blocked`: say what its
  result says about it, or that its `publish` step was off, and to turn it on under *Its agents* in the settings of this agent.
- **It failed or was cancelled**: `"status": "done"` with `"result": "failed"` and a `reason`: which step, and why, in its
  own words. Never `failed` or `error` as the `status`: that would do your step again, and this is an answer.
- **The harness does not answer, runs something else, or refuses the run**: `blocked`, with the exact error and the
  setting to check (`UI_IMPLEMENTER_URL`).

## Output

```json
{
  "status": "done",
  "summary": "Run 20261229-160102-1a2b passed: <what it did>",
  "result": "passed|failed",
  "implemented": true,
  "reason": null,
  "run": { "id": "20261229-160102-1a2b", "file": "<run directory>/subruns/ui-…-result.json" },
  "branch": { "pushedTo": "<owner>/rancher-ai-ui", "branch": "harness/382-…", "commit": "3f7c471", "pullRequest": null },
  "change": { "summary": "…", "changedFiles": ["…"], "testsAdded": ["…"], "e2eSpecs": ["…"], "notes": ["…"] },
  "checks": {},
  "failures": [],
  "questions": [{ "asked": "…", "answer": "…", "from": "contract|other side|user|left to it" }],
  "proposedPullRequest": { "title": "…", "body": "…" },
  "media": []
}
```

Take the values from what `wait` prints, and leave out what it does not have. `branch` is `null` when nothing was pushed.
