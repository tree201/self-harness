# Agent Note: Let the user select persistent personal evolution components

Status: implemented

English | [中文](2026-08-16-personal-evolution-controller.zh.md)

## Problem

Dynamic Cordis Packages can create and run new Host components, but their definitions disappear with the process. Automatic scoring does not express whether a component improves one person's real work, and allowing the model to make a durable acceptance decision would combine component creation and survival authority.

## Decision

The opt-in personal evolution controller in `self-iteration-lab` separates component creation, runtime ownership, automatic screening, and human review. The model creates and proposes a currently running Host-only dynamic Package, Cordis owns its runtime lifecycle, fixed controller policy determines automatic outcomes, and the direct top-level user reviews the remaining candidates.

The lab provides the existing one-shot headless entry and a minimal terminal conversation. The terminal entry replaces only the outer headless driver, creates one Agent Session, and submits every non-empty input line to that Session until `/exit`, `/quit`, or end of input. It uses Node's built-in readline without a web server, UI framework, or additional dependency. Both entries mount the same controller and persistent evolution state.

The model submits structured observations for function, benefit, novelty, reversibility, failures, successful trial count, side effects, declared risk, and concrete evidence. The controller also scans source for filesystem, network, process, credential, and dynamic-code indicators. Evidence below the configured trial threshold keeps the candidate under observation. A failed hard check rejects it. A candidate is accepted automatically only when it meets the trial threshold, is declared low risk, reports no side effects, and has no source risk indicator; every other passing candidate becomes a recommendation.

A manual verdict is valid only when the current user turn contains a complete command line that names the candidate, such as `accept evo-2` or `拒绝 evo-2`. The controller records that exact user-authored line. Accepted source is stored in an owner-only version `1` JSON file with its SHA-256 hash and restored before the root Agent's next model step after restart. Rejection removes the live dynamic Plugin when available and retains the source hash so the same implementation cannot be proposed again. The version change rejects earlier files rather than interpreting missing screening fields.

The first version accepts only Host-only source. It does not promote Client code, modify Presets, infer verdicts from message feedback, or independently verify model-submitted observations. Source indicators route candidates to review; they do not establish that code is safe.

## Alternatives considered

**Let the model choose both screening rules and outcomes.** This would give the component author durable survival authority. The implemented design accepts only the narrow outcome computed by fixed controller policy and routes every risk indicator to the user.

**Require the user to review every candidate.** This preserves complete human authority but makes routine low-risk improvements consume the user's attention. Fixed screening removes failed candidates and automatically accepts only the narrow low-risk class.

**Use aggregate hidden-test scores as the personal verdict.** Hidden tests are useful for bounded programming tasks, but they do not capture whether a component reduces friction in the user's real workflow.

**Rewrite the Agent Preset after acceptance.** Preset mutation broadens the effect beyond this opt-in controller and cannot safely change the composition of a running Session with history.

**Persist every dynamic Package automatically.** This would preserve experiments without a human verdict and allow failed or noisy components to accumulate across restarts.

## Consequences

The Agent removes failed candidates and preserves a narrow class of low-risk improvements without requiring a verdict for each one. The user reviews recommendations that carry declared side effects, elevated risk, or source risk indicators. Rejected implementations remain auditable and blocked from identical reproposal.

Automatic screening still relies on model-submitted trial observations, so it reduces review volume rather than replacing trustworthy evaluation. Accepted source remains dynamic code with the permissions of the Cordis Host runner; persistence is not a security sandbox. The controller stores source locally, restores accepted components as new dynamic Plugin identities, and does not package or distribute them. A failed restore stops the root Agent before its next model request so missing accepted behavior is visible rather than silently skipped.
