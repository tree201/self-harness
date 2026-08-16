# Self Harness

[English](README.md) | 中文

Self Harness 是一个通过持续使用不断改进的实验性个人 Agent。它基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 和 [Cordis](https://github.com/cordiverse/cordis)，利用插件生命周期创建、试用、筛选并保留小型能力组件。

项目目标是建立一个实用的个人迭代闭环：Agent 发现反复出现的工作摩擦，创建范围明确的组件，在真实工作中试用并收集证据。固定控制器策略淘汰失败候选，只自动保留范围狭窄的低风险类型，并把剩余风险交给用户审核。

## 当前闭环

```text
Conversation and real work
  → Agent identifies repeated friction
  → Agent creates a dynamic Cordis component
  → Cordis owns the component's runtime lifecycle
  → Trials produce structured evidence
  → Fixed policy rejects, observes, accepts, or recommends
  → Accepted components restore after restart
```

这条流程从持续对话和真实工作开始，最终把通过筛选的组件恢复到后续进程中。

当前实现包括：

- 在同一个 Agent Session 中持续运行的终端对话；
- 动态的纯 Host Cordis 组件；
- 由隐藏测试驱动的多轮进化实验；
- 基于试用证据和源码风险特征的自动筛选；
- 对需要审核的候选执行明确的用户裁决；
- 已接受组件的持久化恢复；
- 面向候选代码的专用云虚机与容器隔离实验。

## 运行

### 从源码运行

环境要求：

- Node.js `^22.19.0` 或 `>=24.0.0`；
- pnpm；
- 为模型调用配置 `DEEPSEEK_API_KEY`。

```sh
git clone https://github.com/tree201/self-harness.git
cd self-harness
pnpm install
cd self-iteration-lab
npm run verify:personal
npm run verify:terminal
npm run chat
```

终端会持续使用同一个 Agent Session，直到输入 `/exit`、`/quit` 或 Ctrl-D。一次性入口仍然可用：

```sh
npm run assistant -- "<task>"
```

两个入口共用 `self-iteration-lab/.self-iteration/personal-evolution.json` 中的已接受组件状态。

控制器、筛选策略、远程沙箱、验证命令和当前限制详见 [self-iteration lab](self-iteration-lab/README.md)。

## 项目边界

Self Harness 不声称任意自修改代码是安全的，也不把模型提交的试用证据视为可信评测。持久化不是安全沙箱。候选执行必须保持隔离，接受的改动必须可审查，较高风险组件的最终决定权仍属于用户。

这是一个独立的个人项目。仓库保留原 Harness Package 和文档，并在 `self-iteration-lab` 中开发自我迭代能力。DeepSeek Harness 是本项目的上游项目，不对本仓库的改动负责。

## 开发

代码库沿用上游插件架构和仓库检查。请先阅读[架构文档](docs/architecture.md)、[开发指南](docs/development.md)与 [AGENTS.md](AGENTS.md)。

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
