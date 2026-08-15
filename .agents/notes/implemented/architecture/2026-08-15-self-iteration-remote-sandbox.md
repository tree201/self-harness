# Agent Note: Isolate self-iteration candidates on a disposable remote VM

Status: implemented

English | [中文](2026-08-15-self-iteration-remote-sandbox.zh.md)

## Problem

Self-iteration candidates execute generated code and may modify their runtime. Running them on the developer's macOS host would expose local files, credentials, processes, and networks. A normal Docker container alone shares its host kernel and is not a sufficient security boundary for this workload.

## Decision

The self-iteration lab runs candidates on a dedicated disposable cloud VM. The VM protects the developer host; Docker restrictions inside the VM reduce candidate access if generated code behaves incorrectly without escaping the kernel.

A trusted relay and each candidate run in separate containers. The relay receives a root-owned Ark API Key and connects to the Coding Plan Responses API. Candidates receive no model credential, host mount, Docker socket, public network, or cloud metadata access. They connect only to a Docker internal network that contains the relay.

Candidate containers use a read-only root filesystem, a non-root UID, no Linux capabilities, `no-new-privileges`, and CPU, memory, PID, wall-clock, source-size, and output-size limits. The controller treats every candidate container as disposable and accepts only reviewed results from the VM.

The trusted local controller owns hidden tests and evaluates each case in a fresh remote container. The model receives only the task, current best source, aggregate score, and failure category counts. A candidate replaces the current best only when it exits normally and strictly improves the hidden score; every other outcome preserves the previous best. The trusted relay fixes minimal reasoning effort so model output remains bounded and includes candidate source rather than consuming the output budget entirely as reasoning.

## Alternatives considered

**Run candidates directly on macOS.** This gives generated code access to the developer environment and does not meet the isolation requirement.

**Use Docker Desktop as the only boundary.** Container restrictions are useful defense in depth, but they share the Docker VM kernel and do not provide a separate disposable machine for the experiment.

**Use a hosted code sandbox.** E2B and GitHub-hosted runners provide disposable remote execution, but the available dedicated VM already supplies the primary host boundary and keeps the experiment under the user's control.

**Inject the Ark API Key into each candidate.** A candidate could read or exfiltrate the credential. The trusted relay keeps the key outside the candidate and constrains model requests.

## Consequences

The developer's Mac is outside the candidate execution path, and candidate code cannot access the dedicated VM's host files or credentials through the supported interface. A full VM compromise can still affect the disposable cloud machine, so it must not host unrelated data, cloud roles, or services.

The relay is trusted infrastructure. Its outbound policy, request audit, cost budget, and credential rotation require separate controls before unattended long-running experiments. The deployment verifies the current container and network restrictions but does not prove resistance to kernel exploits.
