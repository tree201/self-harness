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

## 安全范围

专用云虚机是保护 macOS 宿主的主要隔离边界，Docker 是虚机内的附加限制。普通容器不被视为抵御内核逃逸的独立安全边界。

当前实验不自动重装或销毁云虚机，不限制可信中继自身超出应用行为的出网访问，也不提供磁盘配额、调用费用预算、请求审计或候选代码上传协议。自我迭代控制器必须在无人值守运行候选版本前补齐这些控制，并且只能取回经过审阅的 diff 或评测结果。
