# Agent Note: Let the user select persistent personal evolution components

Status: implemented

English | [中文](2026-08-16-personal-evolution-controller.zh.md)

## Problem

Dynamic Cordis Packages can create and run new Host components, but their definitions disappear with the process. Automatic scoring does not express whether a component improves one person's real work, and allowing the model to make a durable acceptance decision would combine component creation and survival authority.

## Decision

The opt-in personal evolution controller in `self-iteration-lab` separates three powers. The model creates and proposes a currently running Host-only dynamic Package, Cordis owns its runtime lifecycle, and the direct top-level user alone accepts or rejects it.

A verdict is valid only when the current user turn contains a complete command line that names the candidate, such as `accept evo-2` or `拒绝 evo-2`. The controller records that exact user-authored line; the model cannot provide the durable reason. Accepted source is stored in an owner-only JSON file with its SHA-256 hash and restored before the root Agent's next model step after restart. Rejection removes the live dynamic Plugin when available and retains the source hash so the same implementation cannot be proposed again.

The first version accepts only Host-only source. It does not promote Client code, modify Presets, infer verdicts from message feedback, or assign automatic fitness scores.

## Alternatives considered

**Let the model accept its own candidates.** This would give the component author durable survival authority and could turn an ordinary task request into an unintended acceptance.

**Use aggregate hidden-test scores as the personal verdict.** Hidden tests are useful for bounded programming tasks, but they do not capture whether a component reduces friction in the user's real workflow.

**Rewrite the Agent Preset after acceptance.** Preset mutation broadens the effect beyond this opt-in controller and cannot safely change the composition of a running Session with history.

**Persist every dynamic Package automatically.** This would preserve experiments without a human verdict and allow failed or noisy components to accumulate across restarts.

## Consequences

The user can test model-created components in real work and explicitly retain only useful ones across process restarts. Rejected implementations remain auditable and blocked from identical reproposal.

Accepted source remains dynamic code with the permissions of the Cordis Host runner; persistence is not a security sandbox. The controller stores source locally, restores accepted components as new dynamic Plugin identities, and does not package or distribute them. A failed restore stops the root Agent before its next model request so missing accepted behavior is visible rather than silently skipped.
