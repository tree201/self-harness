# Self-iteration lab

English | [中文](README.zh.md)

This independent experiment verifies the lifecycle of dynamic Cordis capabilities and establishes an execution environment for candidate code on a dedicated cloud VM. It does not modify Harness product packages.

## Cordis lifecycle verification

```sh
cd self-iteration-lab
npm run verify
```

`verify.mjs` defines, runs, stops, and removes two immutable Packages. It asserts that stopping each Host Plugin Fiber removes every service, listener, and effect owned by that Fiber.

## Remote candidate sandbox

The runtime has two trust levels:

```text
Trusted controller
  └─ Dedicated cloud VM
       ├─ Trusted model relay: holds the Ark API Key and can access Ark
       └─ Candidate container: no key, no host mounts, no public network, relay access only
```

`/etc/self-iteration/ark.env` on the server must be owned by `root` with mode `600`. The deployment script does not create or copy this file.

```sh
cd self-iteration-lab
bash sandbox/deploy-tc.sh ubuntu@118.89.200.156
```

The script builds and verifies these restrictions:

- The candidate container runs as UID `10001`, uses a read-only root filesystem, drops every Linux capability, and enables `no-new-privileges`.
- The candidate container has no host directory or Docker socket mount and has CPU, memory, and PID limits.
- The candidate container joins only a Docker internal network. It can access the trusted relay but cannot connect directly to Ark, Tencent Cloud metadata, or the public internet.
- Only the trusted relay receives the Ark API Key. The relay fixes the Coding Plan Responses API, default model, request body size, output token limit, and concurrency limit.
- The one-shot candidate probe is removed after execution. The trusted relay remains available for later candidate runs.

## Multi-round evolution controller

```sh
cd self-iteration-lab
npm run verify:evolution
npm run evolve -- --rounds 5
```

The trusted local controller owns the current best candidate, hidden tests, scores, acceptance decisions, and the trajectory. The model receives only the task, current best source, aggregate score, and failure category counts. Hidden inputs and expected outputs never enter the model prompt.

Each hidden case runs in a fresh remote container with no network, a read-only candidate source mount, a non-root UID, no capabilities, and CPU, memory, PID, wall-clock, source-size, and output-size limits. A candidate is accepted only when it exits normally and strictly improves the hidden score. Equal scores, regressions, crashes, timeouts, malformed model responses, and generation failures preserve the previous best candidate.

`evolution/verify_controller.py` deterministically verifies improvement acceptance, equal-score rejection, regression rejection, crash isolation, timeout isolation, aggregate-only feedback, persistence, and final convergence. The recorded Ark run in `evolution/runs/latest/trajectory.json` improves from `3/10` to `10/10` in the first generated round and stops at full score.

## Personal evolution controller

```sh
cd self-iteration-lab
npm run verify:personal
npm run assistant -- "<task>"
```

The opt-in controller adds three tools to the headless Agent:

- `evolution_list` reads trial, accepted, and rejected candidates.
- `evolution_propose` records the currently running Host-only dynamic Cordis Package as a trial.
- `evolution_decide` accepts or rejects a trial only when the current direct top-level user message contains a complete command line such as `accept evo-2` or `reject evo-2`.

The controller records that exact user-authored command as the verdict reason; the model cannot provide or rewrite it. Accepted source is stored in `self-iteration-lab/.self-iteration/personal-evolution.json` and restored before the next model step after a process restart. Rejection stops and removes the current dynamic Plugin when it still exists. The source hash remains in history, so the same rejected implementation cannot be proposed again.

The first version does not promote Client code, edit an Agent Preset, score candidates automatically, or infer a verdict from passive message feedback. The model creates candidates, Cordis controls their runtime lifecycle, and the user alone decides which candidates persist.

## Security scope

The dedicated cloud VM is the primary boundary protecting the macOS host. Docker adds restrictions inside that VM. An ordinary container is not treated as an independent boundary against kernel escape.

This experiment does not automatically reinstall or destroy the cloud VM, restrict the trusted relay's own outbound access beyond its application behavior, or provide disk quotas, spending budgets, request auditing, or a general candidate upload protocol. The benchmark proves the controller mechanism on a small Python function; it does not establish that self-evolution improves Cordis plugins or real projects. Only reviewed diffs or evaluation results may leave the VM.
