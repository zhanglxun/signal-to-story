# Agent Worker 底层能力优化 · 本轮执行说明

> 范围：`workers/agent` 多源模型接入、本机 CLI（ACP / RPC）接入、后台守护与服务器部署。
> 分支：`1.0.0`（提交 `d330a9b` = P1，`58285f6` = P2～P4）。
> 日期：2026-12。

---

## 1. 背景与目标

改造前的情况：

- `workers/agent/.env.local` 只配置了千问一个源（`qwen_flash`），新增模型要写大量 `SENSE_RUNTIME_<NAME>_*` 环境变量。
- 本机 CLI（Antigravity、OpenCode、Pi、Grok）无法在控制台选中：[entry/runtimes.ts](entry/runtimes.ts) 把所有 ACP CLI 状态写死为 `"unverified"`，而前端只允许选择 `ready` 状态。
- `npm run worker:agent` 只能前台运行，没有后台启停、日志、健康检查和服务器守护方案。

本轮目标分为四个阶段：

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| P1 | 多云端源管理（Qwen / DeepSeek / Kimi / GLM / MiniMax / xAI Grok）+ 声明式 JSON 配置 + `node:doctor` 自检 | ✅ 完成 |
| P2 | 标准 ACP 打通（`agy`、`opencode`、`grok`），本地 CLI 可在控制台选中 | ✅ 完成 |
| P3 | Pi RPC 本地流式驱动（`pi --mode rpc`）+ `localClis` 统一配置 | ✅ 完成 |
| P4 | 后台守护启停（`node:start/stop/restart/status/logs`）+ Docker Compose / systemd / Nginx 部署模板 | ✅ 完成 |

---

## 2. 整体架构

```mermaid
flowchart LR
  console["sense-console（控制台 / Chat）"] -- "脱敏运行时目录 + SSE" --> worker["workers/agent 节点"]
  worker --> registry["RuntimeRegistry"]
  registry --> cloud["PiCloudDriver：云端 API"]
  registry --> acp["AcpSessionDriver：agy / opencode / grok"]
  registry --> pirpc["PiRpcSessionDriver：pi --mode rpc"]
  cloud --> apis["Qwen / DeepSeek / Kimi / GLM / MiniMax / xAI"]
  acp --> localcli["本机官方 CLI（复用本机登录态）"]
  pirpc --> localcli
  config["runtimes.local.json + .env.local"] --> registry
```

- 运行时驱动类型：`"api" | "acp" | "exec"`。
- 密钥只存在于节点本地（`.env.local`），控制台和数据库只收到脱敏后的能力目录（由 `assertCatalogSafe` 校验）。

---

## 3. 各阶段改动

### P1 · 多云端源管理

- **新增 `xai`（Grok）一级 Provider**：默认地址 `https://api.x.ai/v1`。worker 侧和控制台侧的契约与元数据同步更新（两边不互相引用代码）。
  - [loop/contracts/agent-harness.ts](loop/contracts/agent-harness.ts)、[loop/providers.ts](loop/providers.ts)
  - [sense-console/src/contracts/agent-harness.ts](../../sense-console/src/contracts/agent-harness.ts)、[sense-console/src/config/agent-runtimes.ts](../../sense-console/src/config/agent-runtimes.ts)、[models-integration-page.tsx](../../sense-console/src/pages/models-integration-page.tsx)
- **补齐各厂商兼容参数**：[drivers/pi-cloud.ts](drivers/pi-cloud.ts) 的 `piCompatFor` 按端点识别 Qwen（含百炼 `.aliyuncs.com`）、DeepSeek、Kimi、智谱 GLM（`thinkingFormat: "zai"`）、xAI（`max_completion_tokens`）、MiniMax，并允许单个条目用 `compat` 覆盖。
- **声明式 JSON 配置**：[runtime-config.ts](runtime-config.ts) + 模板 [runtimes.example.json](runtimes.example.json)
  - 用 Zod 校验 `version`、`defaults`、`providers`、`runtimes`、`localClis`。
  - **安全强制**：JSON 里的 `apiKey` 只能写 `${ENV_VAR}` 占位符或 `apiKeyEnv` 变量名；写明文密钥会拒绝加载。
  - 和 `SENSE_API_RUNTIMES` 合并时，`runtimeId` 或 `profile` 相同的条目以环境变量为准；文件路径可用 `SENSE_RUNTIMES_FILE` 指定。
  - `*.local.json` 已加入 [.gitignore](../../.gitignore)。
- **出稿队列复用 Chat 运行时目录**：[config.ts](config.ts) 中 `resolveQueueLlmClient` 的优先级为：`SENSE_LLM_RUNTIME` / `SENSE_EVAL_LLM_RUNTIME` > 传统 `SENSE_LLM_*` / `SENSE_EVAL_LLM_*` > JSON 中的 `defaults.generator` / `defaults.evaluator`。
- **节点自检**：[doctor.ts](doctor.ts) → `npm run node:doctor`
  - 默认离线检查，不产生费用：核心变量、HTTP 入口、运行时目录、脱敏校验、本地 CLI 可执行性、队列模型解析。
  - `--probe`：额外检查 `/v1/health`、厂商的 `/models` 接口，以及 ACP `initialize` / Pi RPC `get_state` 握手。这些都不发对话，不消耗 token。
  - `--json`：输出机器可读的结果。

### P2 · 标准 ACP 打通

- 新增 [drivers/executable.ts](drivers/executable.ts)（检测可执行文件）。
- [drivers/acp-config.ts](drivers/acp-config.ts) / [drivers/acp-registry.ts](drivers/acp-registry.ts) 加入以下 CLI，均标记为 `verified: true`，并支持用 `defaultEnv` 设置沙箱默认值：

| CLI | 本机版本 | 启动方式 | 默认安全措施 |
| --- | --- | --- | --- |
| Antigravity `agy` | 1.5.25 | `agy acp --sandbox` | `--sandbox` |
| OpenCode `opencode` | 2.4.4 | `opencode acp` | 宿主 fs/terminal 能力关闭 |
| Grok `grok` | 1.0.104 | `grok agent --no-leader stdio` | `GROK_SANDBOX=workspace` |
| Codex / Claude Code | — | `codex-acp` / `claude-agent-acp` | 已纳入默认 `localClis`；未安装适配器时显示「未安装」，安装后自动就绪 |

- 修复卡点：[entry/runtimes.ts](entry/runtimes.ts) 现在会把**本机可执行且已验证**的 CLI 上报为 `"ready"`，控制台可以直接选中。

### P3 · Pi RPC 本地流式驱动

- 新增 [drivers/pi-rpc-driver.ts](drivers/pi-rpc-driver.ts)（`PiRpcRegistry` + `PiRpcSessionDriver`，`id: "exec:pi"`），通过 `pi --mode rpc --no-tools` 的官方 NDJSON RPC 协议流式对话。
- [loop/chat/driver.ts](loop/chat/driver.ts)、[handlers/chat-turn.ts](handlers/chat-turn.ts) 的驱动类型扩展为 `"api" | "acp" | "exec"`。
- 控制台 [cli-agents-page.tsx](../../sense-console/src/pages/cli-agents-page.tsx)、[runtime-node-groups.tsx](../../sense-console/src/components/runtime-catalog/runtime-node-groups.tsx) 同时展示 `acp` 和 `exec` 两类本地 CLI。
- 测试替身：[drivers/testing/fake-pi-rpc.js](drivers/testing/fake-pi-rpc.js)。

### P4 · 后台守护与部署

- **本机后台启停**：纯 Node 实现的 [node-ctl.ts](node-ctl.ts)，PID 和日志放在 `output/agent-node/`。

  ```bash
  npm run node:start     # 后台启动
  npm run node:status    # 进程状态 + /v1/health 健康检查
  npm run node:logs -f   # 实时日志
  npm run node:restart
  npm run node:stop      # 优雅停止（--force 强制）
  ```

- **Docker Compose**：[docker-compose.yml](../../docker-compose.yml) + [.env.compose.example](../../.env.compose.example)，补齐 HTTP/SSE 端口、`SENSE_HTTP_*`、`SENSE_NODE_ID`、多源变量和 `/v1/health` 健康检查。用 `docker compose up -d agent-worker` 后台常驻。
- **Linux systemd**：[deploy/signal-to-story-agent.service.example](deploy/signal-to-story-agent.service.example)（`Restart=always`、`EnvironmentFile`，日志进 `journalctl`）。
- **Nginx 反向代理**：[deploy/nginx-agent-sse.conf.example](deploy/nginx-agent-sse.conf.example)（关闭 `proxy_buffering`，保证 SSE 流式输出）。
- 收到 `SIGINT` / `SIGTERM` 后：停止认领新任务，等当前回合落库，然后清理 ACP 子进程。

---

## 4. 配置指南（现在就可以配置和测试）

`workers/agent/.env.local` 和 `workers/agent/runtimes.local.json` 都已被 Git 忽略，本地填写密钥不会进入仓库。

### 4.1 云端模型

```bash
cp workers/agent/runtimes.example.json workers/agent/runtimes.local.json
```

在 `workers/agent/.env.local` 中按需填写：

```bash
SENSE_PROVIDER_QWEN_API_KEY=<key>
SENSE_PROVIDER_DEEPSEEK_API_KEY=<key>
SENSE_PROVIDER_KIMI_API_KEY=<key>
SENSE_PROVIDER_ZHIPU_API_KEY=<key>
SENSE_PROVIDER_XAI_API_KEY=<key>
# SENSE_PROVIDER_MINIMAX_API_KEY=<key>   # 模板默认关闭
```

在 `runtimes.local.json` 中，把不用的 provider 或 runtime 设为 `"enabled": false`。模板内置的条目有：`qwen_flash`、`deepseek_chat`、`deepseek_reasoner`、`kimi_k2`、`glm4_plus`、`grok_4`、`minimax_text`（默认关闭）。

### 4.2 本机 CLI

两种方式任选一种：

- 在 `runtimes.local.json` 的 `localClis` 中，把 `agy` / `opencode` / `grok` / `pi` 的 `"enabled"` 改为 `true`；
- 或在 `.env.local` 中写：`SENSE_ACP_CLIS=agy,opencode,grok` 和 `SENSE_PI_RPC_ENABLED=true`。

本机 CLI 需要先在终端用各自的官方命令完成登录（例如 `pi auth`、`grok login`）。

### 4.3 自检与启动

```bash
npm run node:doctor              # 离线自检
npm run node:doctor -- --probe   # 探活 + 协议握手（不消耗 token）
npm run node:start               # 后台启动
npm run node:status
```

> [!IMPORTANT]
> 如果已有一个前台 `npm run worker:agent` 占用 `127.0.0.1:8787`，请先按 `Ctrl+C` 停掉它，再用 `node:start` 启动。
> 启动后在控制台「系统 → 国内大模型接入 / 本地 CLI 接入」或 Chat 的模型选择器中选择并测试。

> [!WARNING]
> `node:doctor` 检测到 `.env.local` 中有 `SUPABASE_SERVICE_ROLE_KEY`。Agent Worker 只需要 Publishable Key + 节点令牌，建议删除这一项。

---

## 5. 本机 CLI 的安全性与封号风险

### 5.1 调用模式

和 T3 Code 的原理相同：调用各工具**官方提供的无头协议入口**（ACP / RPC），不做逆向抓包、不读取 Cookie、不伪造请求头。CLI 使用它在本机自己保存的登录态、订阅或配置；`workers/agent` **不读取、不提取、不转发**任何 CLI 的 OAuth Token。

### 5.2 代码层隔离

- **环境变量白名单**：`buildAcpEnv` / `FORBIDDEN_ENV` 屏蔽所有 `SENSE_*`、`SUPABASE_*`、`*_API_KEY`、`*_TOKEN`、`*_SECRET`、`*_PASSWORD`。本地 CLI 子进程拿不到平台令牌或云端 API Key。
- **沙箱与最小权限**：每个会话使用独立的 `0700` 临时工作目录；ACP 握手时宿主的 `fs` / `terminal` 能力全部设为 `false`；`agy --sandbox`、`GROK_SANDBOX=workspace`、`pi --no-tools`。
- **人工放行**：需要确认的操作统一转为前端的 `permission_request`，由人逐次允许或拒绝。
- **并发上限**：节点级本地 CLI 子进程默认最多 `3` 个。

### 5.3 封号风险分级

| 调用形态 | 风险 | 适用场景 |
| --- | --- | --- |
| 云端 API Key（Qwen / DeepSeek / Kimi / GLM / xAI 等） | 无封号风险（官方计费 API） | 7×24 云端节点、出稿队列、手机端 `/h5/chat` |
| 本机个人订阅 CLI（Antigravity / Grok / Codex / Claude 等） | 个人交互自用时风险低 | 本人在工作台发起的交互对话 |

> [!CAUTION]
> 多数个人订阅条款禁止**多人共享 / 转售**和**无人值守的高频自动化批处理**。因此本架构约定：长任务和定时出稿队列不使用个人订阅 CLI；不要把本机订阅节点开放给他人使用。

---

## 6. 验证结果

| 检查项 | 结果 |
| --- | --- |
| `npm run typecheck && npm run lint` | 通过，0 错误 |
| `npm test` | 42 个测试文件，404 条用例全部通过 |
| `sense-console`：`typecheck` / `lint` / `test` / `build` | 36 个测试文件，222 条用例通过，生产构建成功 |
| `npm run node:doctor` | `Summary: ALL CHECKS PASSED`（1 条 service role 警告），输出中没有密钥 |
| `npm run node:status` | 状态报告正常；检测到 8787 端口上有一个前台运行的节点 |
| 本机协议握手 | `agy` / `opencode` / `grok` 通过 ACP v1 握手；`pi` 通过 RPC `get_state` 握手 |

新增或扩展的测试：`pi-cloud.test.ts`、`runtime-config.test.ts`、`doctor.test.ts`、`pi-rpc-driver.test.ts`、`node-ctl.test.ts`、`acp-driver.test.ts`、`entry-units.test.ts`、`sense-console/src/test/runtime-config-pages.test.tsx`、`agent-runtimes.test.ts`。

---

## 7. 后续可选事项

1. 安装 `codex-acp` / `claude-agent-acp` 适配器，接入 Codex 和 Claude Code。
2. 填好各厂商 Key 后，运行 `node:doctor -- --probe` 做真实端点探活，并在 Chat 中逐个模型实测。
3. 服务器部署：按 `.env.compose.example` 准备环境，`docker compose up -d agent-worker`，再配置 Nginx/Caddy 的 HTTPS 反向代理。
4. 本机节点需要公网访问时，用 Cloudflare Tunnel 并填写 `SENSE_HTTP_PUBLIC_URL`。
5. 从 `.env.local` 中删除 `SUPABASE_SERVICE_ROLE_KEY`。
