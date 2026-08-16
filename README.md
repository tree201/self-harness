# Self Harness

English | [中文](README.zh.md)

Self Harness is an experimental personal agent that improves through continued use. It is built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) and [Cordis](https://github.com/cordiverse/cordis), using their plugin lifecycle to create, test, select, and retain small capabilities.

The goal is a practical personal iteration loop: the Agent notices repeated friction, creates a narrowly scoped component, exercises it in real work, and gathers evidence. Fixed controller policy rejects failed candidates, automatically retains only a narrow low-risk class, and asks the user to review the remaining risk.

## Current loop

```text
Conversation and real work
  → Agent identifies repeated friction
  → Agent creates a dynamic Cordis component
  → Cordis owns the component's runtime lifecycle
  → Trials produce structured evidence
  → Fixed policy rejects, observes, accepts, or recommends
  → Accepted components restore after restart
```

The current implementation includes:

- a persistent terminal conversation using one Agent Session;
- dynamic Host-only Cordis components;
- multi-round hidden-test evolution experiments;
- automatic screening based on trial evidence and source-risk indicators;
- explicit user verdicts for candidates that require review;
- durable restoration of accepted components;
- a dedicated cloud-VM and container isolation experiment for candidate code.

## Run

### Run from source

Requirements:

- Node.js `^22.19.0` or `>=24.0.0`;
- pnpm;
- a configured `DEEPSEEK_API_KEY` for model calls.

```sh
git clone https://github.com/tree201/self-harness.git
cd self-harness
pnpm install
cd self-iteration-lab
npm run verify:personal
npm run verify:terminal
npm run chat
```

The terminal keeps one Agent Session until `/exit`, `/quit`, or Ctrl-D. The one-shot entry remains available:

```sh
npm run assistant -- "<task>"
```

Both entries share the accepted-component state in `self-iteration-lab/.self-iteration/personal-evolution.json`.

See [the self-iteration lab](self-iteration-lab/README.md) for the controller, screening policy, remote sandbox, verification commands, and current limitations.

## What this project is not

Self Harness is not a claim that arbitrary self-modifying code is safe or that model-reported trial evidence is trustworthy. Persistence is not a sandbox. Candidate execution must remain isolated, accepted changes must remain inspectable, and the user retains authority over elevated-risk components.

This repository is an independent personal project. It preserves the original Harness packages and documentation while developing the self-iteration work in `self-iteration-lab`. DeepSeek Harness remains the upstream project and is not responsible for this repository's changes.

## Development

The codebase follows the upstream plugin architecture and repository checks. Start with [the architecture documentation](docs/architecture.md), [the development guide](docs/development.md), and [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
