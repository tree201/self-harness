# Self-iteration lab

[English](README.md) | 中文

这个独立实验验证 Cordis 动态能力的生命周期，并在专用云虚机中建立候选代码的执行环境。它不修改 Harness 产品包。

## Cordis 生命周期验证

```sh
cd self-iteration-lab
npm run verify
```

`verify.mjs` 依次定义、运行、停止和删除两个不可变 Package，并断言每个 Host Plugin Fiber 拥有的 service、listener 和 effect 均在停止时清理。

## 远程候选沙箱

运行环境分为两个信任等级：

```text
Trusted controller
  └─ Dedicated cloud VM
       ├─ Trusted model relay: holds the Ark API Key and can access Ark
       └─ Candidate container: no key, no host mounts, no public network, relay access only
```

服务器上的 `/etc/self-iteration/ark.env` 必须由 `root` 拥有且权限为 `600`。部署脚本不会创建或复制该文件。

```sh
cd self-iteration-lab
bash sandbox/deploy-tc.sh ubuntu@118.89.200.156
```

脚本构建并验证以下限制：

- 候选容器以 UID `10001` 运行，根文件系统只读，删除全部 Linux capabilities，并启用 `no-new-privileges`。
- 候选容器没有宿主目录和 Docker socket 挂载，限制 CPU、内存和 PID 数量。
- 候选容器只连接 Docker internal 网络；它能访问可信中继，但不能直连 Ark、腾讯云 metadata 或公网。
- Ark API Key 只注入可信中继。中继固定 Coding Plan Responses API、默认模型、请求体大小、输出 Token 和并发上限。
- 一次性候选探针运行后删除；可信中继保留，供后续候选运行使用。

## 多轮进化控制器

```sh
cd self-iteration-lab
npm run verify:evolution
npm run evolve -- --rounds 5
```

可信本地控制器拥有当前最佳候选版本、隐藏测试、分数、接受决策和轨迹。模型只收到任务、当前最佳源码、聚合分数和失败类别计数；隐藏输入和期望输出不会进入模型提示。

每个隐藏用例都在全新的远程容器中运行，容器无网络，只读挂载候选源码，使用非 root UID、空 capabilities，以及 CPU、内存、PID、执行时间、源码大小和输出大小限制。只有正常退出且严格提高隐藏分数的候选版本才会被接受；同分、退化、崩溃、超时、模型响应格式错误和生成失败都会保留原最佳版本。

`evolution/verify_controller.py` 确定性验证提升接受、同分拒绝、退化拒绝、崩溃隔离、超时隔离、仅聚合反馈、持久化和最终收敛。`evolution/runs/latest/trajectory.json` 记录的 Ark 运行在首个生成轮次从 `3/10` 提升到 `10/10`，并在满分时停止。

## 个人进化控制器

```sh
cd self-iteration-lab
npm run verify:personal
npm run verify:terminal
npm run chat
```

`chat` 启动一个最小终端对话，并在输入 `/exit`、`/quit` 或 Ctrl-D 前持续使用同一个 Agent Session。它只使用 Node 内置的 readline，不引入 Web 服务器、UI 框架或新依赖。一次性入口 `npm run assistant -- "<task>"` 仍可使用，两个入口共用同一份持久进化状态。

这个可选控制器为 headless Agent 增加四个工具：

- `evolution_list` 读取试用中、已推荐、已接受和已拒绝的候选。
- `evolution_propose` 将当前正在运行的纯 Host 动态 Cordis Package 登记为试用候选。
- `evolution_screen` 提交结构化试用证据，供控制器自动筛选。
- `evolution_decide` 允许用户用完整命令行接受或拒绝试用候选或推荐项，例如 `接受 evo-2` 或 `拒绝 evo-2`。

筛选检查功能、收益、新颖性、可回滚性、失败次数、成功试用次数、副作用、声明风险，以及源码中对文件系统、网络、进程、凭据或动态代码的风险特征。证据不足时继续观察；硬检查失败时自动淘汰。只有至少完成三次成功试用、声明为低风险、没有副作用且源码没有风险特征的候选才会自动接受。其他通过筛选的候选会推荐给用户。

需要人工审核时，控制器记录用户写出的准确裁决命令。已接受源码保存在 `self-iteration-lab/.self-iteration/personal-evolution.json`，进程重启后会在下一次模型步骤前恢复。拒绝候选时，如果对应动态 Plugin 仍在当前进程中，控制器会停止并删除它。源码哈希继续保留在历史中，因此同一个被拒绝的实现不能再次提交。状态格式版本 `1` 会拒绝旧版控制器写入的文件，而不是猜测其含义。

首版不晋升 Client 代码，不修改 Agent Preset，不从普通消息反馈中推断裁决，也不能独立核实 Agent 声称的试用证据。源码风险匹配只是保守的审核分流，不是安全分析。模型负责创造和初筛候选，Cordis 负责运行时生灭，用户只审核剩余风险。

## 安全范围

专用云虚机是保护 macOS 宿主的主要隔离边界，Docker 是虚机内的附加限制。普通容器不被视为抵御内核逃逸的独立安全边界。

当前实验不自动重装或销毁云虚机，不限制可信中继自身超出应用行为的出网访问，也不提供磁盘配额、调用费用预算、请求审计或通用候选代码上传协议。该基准只证明控制器机制可用于一个小型 Python 函数，不能证明自我进化会改善 Cordis Plugin 或真实项目。离开虚机的内容只能是经过审阅的 diff 或评测结果。
