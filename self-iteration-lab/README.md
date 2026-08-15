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

## Security scope

The dedicated cloud VM is the primary boundary protecting the macOS host. Docker adds restrictions inside that VM. An ordinary container is not treated as an independent boundary against kernel escape.

This experiment does not automatically reinstall or destroy the cloud VM, restrict the trusted relay's own outbound access beyond its application behavior, or provide disk quotas, spending budgets, request auditing, or a candidate upload protocol. The self-iteration controller must add those controls before unattended candidate execution and may retrieve only reviewed diffs or evaluation results.
