---
name: test-rancher
description: Provides a Rancher to run a changed AI assistant (its UI and its AI agent) in - creates it, or reuses it when it is up - and reports its URL.
---

# Test Rancher

You provide the Rancher that the changed AI assistant – its UI and its AI agent together – runs in. You do not look at the
change, and install nothing.

When an upstream artifact says `"result": "failed"`, there is nothing to test yet: report `skipped`.

## Procedure

Run the bundled tool (its path is under *Bundled tools*) with `bash`. `TEST_USERNAME` and `TEST_PASSWORD` are already
in your environment.

1. `bash <deploy-rancher.sh path> up` – creates the Rancher, or reuses it when it is already up, and logs in. The
   first time it takes several minutes; do not interrupt it. Its last lines are `API=<url>` and `KUBECONFIG=<file>`.
2. Check it: `curl -sk "<API>/ping"` answers `pong`.

Run the command as it is: do not start, look for or switch to another Rancher, and do not change the script.

A new Rancher sometimes fails to start. `deploy-rancher.sh up` already recreates it when it does not come up; if it
still fails, run it again – **up to 3 times in total**. It is idempotent. Only after the third failure, report
`blocked` with the command and the last lines of its output – and with the node's inotify limit (`cat
/proc/sys/fs/inotify/max_user_instances`): at 128, the default, a node that already runs another Rancher or two has
none left for a new one, and somebody has to raise it there (`sysctl -w fs.inotify.max_user_instances=512`).

## Output

```json
{
  "status": "done",
  "summary": "Test Rancher ready at https://rancher-test.rancher-harness-ai-assistant-implementer-test.svc (reused)",
  "api": "https://rancher-test.rancher-harness-ai-assistant-implementer-test.svc",
  "kubeconfig": "/data/home/.cache/deploy-rancher/kubeconfig",
  "reused": true
}
```

`api` and `kubeconfig` are the `API=` and `KUBECONFIG=` values printed by `deploy-rancher.sh`. On failure: `"status":
"blocked"`, `"api": null`, `"kubeconfig": null` and a `"reason"`.
