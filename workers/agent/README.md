# Agent Harness Worker

独立进程，消费 `public.agent_jobs`，执行「Context Pack → 生成 → 确定性预检 → 独立 LLM 评估 → 重写（≤ max_rounds）→ 直接写入草稿 / 转人工」。设计与接口见 [docs/modules/harness.md](../../docs/modules/harness.md)。

- 队列入口（`entry/queue.ts`）只做 outbound 连接（Supabase HTTPS + 模型 API）；只有设置了 `SENSE_HTTP_PORT` 时才额外监听 Chat 的 HTTP/SSE 端口（`entry/http.ts`，见下方「Chat HTTP 入口」）。
- 只持有**公开 key + 节点令牌**（DB2c-2），所有读写都走 `node_*` RPC：只能认领本组织的任务、只能写自己正在执行的任务；不能批准、不能写知识库/决定记忆、不能写发布记录（数据库拒绝）。不需要也不应该配置 `service_role`。
- 产出经 `node_write_document_draft` 校验 `base_revision` 后直接写入 `content_documents` 新草稿版本（DB2c-3；若期间人工改过稿件则拒绝覆盖并转失败 `stale_target`），任务置为 `pending_review`，人工在控制台复核通过后任务自动转为 `succeeded`。

## 运行

```bash
# 在仓库根目录执行（根 package.json 提供运行时依赖与命令）
npm install
# 先在控制台「本地 Agent → 执行节点」新建节点，令牌只显示一次
cp workers/agent/.env.example workers/agent/.env.local   # 填 SUPABASE_URL、SUPABASE_PUBLISHABLE_KEY、SENSE_NODE_TOKEN 与模型配置；已被 .gitignore 忽略

# 前台运行（适合开发调试）
npm run worker:agent

# 后台守护与管理（纯 Node，PID 与日志放在已被忽略的 output/agent-node/）
npm run node:start              # 后台启动并检查 /v1/health
npm run node:status             # 查看运行状态与健康检查
npm run node:logs               # 查看最近日志（加 -f 实时跟随）
npm run node:restart            # 平滑重启
npm run node:stop               # 优雅退出（加 --force 强制停止）
```

`npm run worker:agent` 启动时自动读取 `workers/agent/.env.local`（Node `--env-file-if-exists`），不需要先 `source`。文件不存在时照常启动；终端里已经设置的同名环境变量优先，容器部署由平台注入变量即可。

`SIGINT` / `SIGTERM`：停止认领新任务并中止当前调用；不写失败状态，租约过期后任务重新排队，并从最后一个已落库步骤恢复。

## 快速使用

```bash
# 1. 复制声明式多模型配置模板（已被 .gitignore 忽略）
cp workers/agent/runtimes.example.json workers/agent/runtimes.local.json

# 2. 在 workers/agent/.env.local 填入各厂商 API Key（如 SENSE_PROVIDER_DEEPSEEK_API_KEY=...）
# 3. 离线自检 + 轻量探活（确认密钥和端点可用）
npm run node:doctor
npm run node:doctor -- --probe

# 4. 启动节点
npm run worker:agent
```

## 两种部署方式（同一份代码）

1. **云端容器 / Linux systemd 7×24 常驻**：
   - Docker Compose：使用仓库根目录 `docker-compose.yml`（构建上下文为仓库根目录），环境变量由 `.env` 或平台 Secret 注入，默认将 HTTP 入口绑定到宿主机 `127.0.0.1:8787` 并附 `/v1/health` 健康检查，外层配 Nginx HTTPS 反代（参考 `workers/agent/deploy/nginx-agent-sse.conf.example`，务必关闭 `proxy_buffering`）。水平扩展＝多跑几个副本（`SKIP LOCKED` 保证队列任务不重复）。
   - Linux 裸机 systemd：参考 `workers/agent/deploy/signal-to-story-agent.service.example`。
2. **个人电脑作为本地算力节点**：在本机直接 `npm run node:start`（或前台 `npm run worker:agent`）。适合复用本机已登录的 CLI（ACP 或 Pi RPC）。只需出站网络、无需公网 IP（若需手机/线上控制台直连可配 Cloudflare Tunnel 到 `SENSE_HTTP_PUBLIC_URL`）。建议：
   - 用 `SENSE_WORKER_JOB_TYPES` 只认领需要本机能力的任务类型；
   - 每台机器一个节点（控制台里能看到在线状态，任务表 `node_id` 记录是谁在执行），`SENSE_WORKER_ID` 只用于日志；
   - 机器丢了或令牌泄露：在控制台吊销该节点，令牌立即失效，正在跑的任务租约过期后重新排队。

## 驱动

| 驱动 | 状态 | 说明 |
| --- | --- | --- |
| Cloud（OpenAI 兼容） | 可用 | Qwen / Kimi / DeepSeek / GLM / MiniMax / xAI / 自建网关。429 与“请求未发出”的网络错误可重试；超时、5xx、空输出视为**可能已计费**，不自动重试。 |
| `codex-cli` | 可用（参数已核对 `codex exec --help`，codex-cli 0.167.2） | 队列无状态批处理兜底：`codex exec --skip-git-repo-check --ephemeral --sandbox read-only --color never -C <临时空目录> -o <最终消息文件> -`，prompt 走 **stdin**；子进程 env 为白名单。 |
| Pi 云端内核（`drivers/pi-cloud.ts`） | 可用 | Chat 回合 `AgentSessionDriver`（`api:*`），配置见下方「运行时目录」。 |
| 本地 ACP CLI（`drivers/acp-driver.ts`） | `agy` / `opencode` / `grok` 已验证握手；`codex` / `claude` 安装适配器即就绪 | 通过 `@agentclientprotocol/sdk` JSON-RPC over stdio 驱动本机 CLI：`agy acp --sandbox`、`opencode acp`、`grok agent --no-leader stdio`（默认 `GROK_SANDBOX=workspace`）、`codex-acp`、`claude-agent-acp`。子进程 env 严格白名单过滤，不声明 `fs`/`terminal` 能力。 |
| 本地 Pi RPC（`drivers/pi-rpc-driver.ts`） | 可用（`exec:pi`） | 通过 `pi --mode rpc --no-tools` NDJSON stdio 驱动本机已安装的 `pi` CLI，支持流式推理/正文、单会话隔离目录与 `switch_session` 续接。 |

## 运行时目录

Chat 用的云端 API 运行时（`PiCloudDriver`，基于 `@earendil-works/pi-*@1.5.2`）支持**声明式 JSON 配置（推荐）**与**环境变量**两种方式，也可混合使用（同 `runtimeId` 或同 `profile` 时环境变量覆盖 JSON）。

### 方式 A：声明式 JSON（推荐，`workers/agent/runtimes.local.json`）

```bash
cp workers/agent/runtimes.example.json workers/agent/runtimes.local.json
# 密钥统一写在 workers/agent/.env.local（如 SENSE_PROVIDER_DEEPSEEK_API_KEY=...）
# JSON 中只写 "${ENV_VAR}" 占位符或 apiKeyEnv 字段，严禁写入明文密钥（会被拒绝加载）
```

- 默认读取 `workers/agent/runtimes.local.json`（已被 `.gitignore` 忽略），也可通过 `SENSE_RUNTIMES_FILE=/path/to/runtimes.json` 指定路径；
- 支持 `providers` 块为同厂商多模型共享 `apiKey` / `baseUrl` / `enabled`（若未单独填 `SENSE_PROVIDER_<P>_API_KEY`，且 `SENSE_LLM_*` / `SENSE_EVAL_LLM_*` 已配置同厂商的云端 Key，会自动复用），支持单条 `enabled: false` 开关；
- 支持 `defaults.generator` / `defaults.evaluator` 指定队列出稿默认模型；也可通过 `SENSE_LLM_RUNTIME=<profile>` / `SENSE_EVAL_LLM_RUNTIME=<profile>` 直接复用目录中的配置（优先级：`SENSE_LLM_RUNTIME` > `SENSE_LLM_*` > `defaults.generator`）。

### 方式 B：纯环境变量（`SENSE_API_RUNTIMES`）

由 `runtime-registry.ts` 从环境变量读取，一个节点可同时配多个 Profile。与出稿用的 `SENSE_LLM_*` / `SENSE_EVAL_LLM_*` 互不影响（未设置 `SENSE_LLM_RUNTIME` 时）。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `SENSE_API_RUNTIMES` | 是 | 逗号分隔的 Profile 名（字母、数字、下划线），如 `qwen_flash,deepseek_chat` |
| `SENSE_RUNTIME_<PROFILE>_PROVIDER` | 是 | `qwen` / `kimi` / `deepseek` / `zhipu` / `minimax` / `xai` / `openai-compatible` |
| `SENSE_RUNTIME_<PROFILE>_MODEL` | 是 | 发给厂商的模型 id |
| `SENSE_RUNTIME_<PROFILE>_API_KEY` | 否 | 未填时用 `SENSE_PROVIDER_<PROVIDER>_API_KEY`（同厂商多个模型共用一把 Key）；都没有则目录里标 `unavailable` |
| `SENSE_RUNTIME_<PROFILE>_BASE_URL` | 否 | 未填时用 `SENSE_PROVIDER_<PROVIDER>_BASE_URL`，再退回厂商默认地址；不能内嵌账号密码 |
| `SENSE_RUNTIME_<PROFILE>_LABEL` | 否 | 控制台显示名，默认「厂商名 · 模型」 |
| `SENSE_RUNTIME_<PROFILE>_REASONING` | 否 | 思考型模型填 `true`（默认 `false`）；用户关闭思考时只把本轮 `reasoning` 传空，模型标记不变 |
| `SENSE_RUNTIME_<PROFILE>_CONTEXT_WINDOW` / `_MAX_OUTPUT_TOKENS` | 否 | 默认 32768 / 4096，用于上下文截断 |
| `SENSE_RUNTIME_<PROFILE>_INPUT_CENTS_PER_1K` / `_OUTPUT_CENTS_PER_1K` | 否 | 单价（分 / 千 token）；都不填则按 0 计、目录标 `priced: false`，只受 `max_rounds` 约束 |
| `SENSE_RUNTIME_<PROFILE>_TIMEOUT_MS` | 否 | 单次请求超时 |

运行时 id 为 `api:<provider>:<model>`（模型名转小写，非法字符换成 `-`）。内置各厂商 `compat` 自动适配：DashScope / 阿里云百炼 MaaS 自动带 Qwen `compat`，DeepSeek 与 Kimi 自动带对应思考/消息兼容字段（含 `kimi-k3`），智谱 GLM 自动带 `thinkingFormat: "zai"`，xAI Grok 自动使用 `max_completion_tokens`；必要时可在 JSON 条目中用 `compat` 覆写。

示例（值均为占位，勿提交真实 Key）：

```bash
SENSE_API_RUNTIMES=qwen_flash,deepseek_chat,deepseek_reasoner
SENSE_RUNTIME_QWEN_FLASH_PROVIDER=qwen
SENSE_RUNTIME_QWEN_FLASH_MODEL=qwen3.8-flash
SENSE_RUNTIME_QWEN_FLASH_API_KEY=<dashscope-key>
SENSE_RUNTIME_QWEN_FLASH_REASONING=true
SENSE_RUNTIME_QWEN_FLASH_CONTEXT_WINDOW=131072
SENSE_PROVIDER_DEEPSEEK_API_KEY=<deepseek-key>
SENSE_RUNTIME_DEEPSEEK_CHAT_PROVIDER=deepseek
SENSE_RUNTIME_DEEPSEEK_CHAT_MODEL=deepseek-chat
SENSE_RUNTIME_DEEPSEEK_REASONER_PROVIDER=deepseek
SENSE_RUNTIME_DEEPSEEK_REASONER_MODEL=deepseek-reasoner
SENSE_RUNTIME_DEEPSEEK_REASONER_REASONING=true
```

节点上报的能力目录只含 `id / kind / provider / model / label / capabilities / context_window / max_output_tokens / priced / status`，不含 Key、Base URL 与令牌（构造后再按已配置的 Key 逐一比对兜底）。worker 启动时经 `node_report_capabilities` 上报一次，之后每 5 分钟刷新（`NodeCapabilityReporter` + `entry/capabilities.ts`）。本地 CLI（`localClis` / `SENSE_ACP_CLIS` / `SENSE_PI_RPC_ENABLED`）在 HTTP 入口开启时一并上报：本机可执行且已验证协议握手的条目（如 `agy`、`opencode`、`grok`、`pi`）标记 `status: "ready"`，未找到可执行文件标记 `"unavailable"`，未核验适配器（如 `codex-acp` / `claude-agent-acp`）标记 `"unverified"`；同时带 `supports_http_sse: true` 与 `http_endpoint_hint`。

## Chat HTTP 入口

接口与事件格式以 [docs/modules/chat.md](../../docs/modules/chat.md) 2.4「HTTP 接口约定 v1」为准：`POST /v1/chat/turns`、`POST /v1/chat/turns/regenerate`、`POST /v1/chat/turns/{job_id}/permissions/{request_id}`、`GET /v1/health`。每轮：校验用户 JWT（Supabase `getUser`）→ 以**用户 JWT**（RLS 生效）调 `send_chat_message` / `regenerate_chat_turn`（`p_target_node_id` = 本节点）→ 以**节点令牌**调 `node_claim_job` → SSE 流式输出（`handlers/chat-turn.ts`）。认领失败时以用户身份 `cancel_agent_job` 释放会话，返回 `409 claim_failed`。浏览器断开不等于取消，回合跑完照常落库；停止只认 `cancel_agent_job`（心跳每 lease/3 检查）。Chat 工具（`capture_intake` / `read_work_item` / `enqueue_content_draft`）以用户身份各调一个固定 RPC，模型拿不到 JWT。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `SENSE_HTTP_PORT` | 否 | 设置后开启 HTTP 入口；不设则只跑队列 |
| `SENSE_HTTP_HOST` | 否 | 监听地址，默认 `127.0.0.1`（走隧道）；容器内填 `0.0.0.0` |
| `SENSE_NODE_ID` | 开 HTTP 时必填 | 本节点在控制台「执行节点」里的 id（uuid），写进回合的 `target_node_id`；填错会导致每轮 `409 claim_failed` |
| `SENSE_HTTP_PUBLIC_URL` | 否 | 浏览器访问本节点的公网地址（HTTPS / 隧道），上报为 `http_endpoint_hint`；默认 `http://localhost:<port>` |
| `SENSE_HTTP_ALLOWED_ORIGINS` | 否 | 逗号分隔的控制台来源（如 `https://<console-domain>`），只写协议 + 域名 + 端口；`localhost` / `127.0.0.1` 任意端口始终放行 |
| `SENSE_HTTP_MAX_TURNS_PER_USER` | 否 | 每用户同时进行的回合数，默认 2 |
| `SENSE_HTTP_TURNS_PER_MINUTE` | 否 | 每用户每分钟发起回合数，默认 20 |
| `SENSE_CHAT_BUDGET_CENTS` / `SENSE_CHAT_MAX_ROUNDS` | 否 | 单轮费用上限（分）/ 模型调用轮次，经 `p_runtime` 传给数据库（夹紧到 1–500 / 1–20）；不设用数据库默认 50 / 8 |
| `SENSE_READER_RUNTIME` | 否 | 读者站「问星火」用的云端运行时 id（`api:…`）；不设则用目录里第一个可用的云端模型。读者站域名也要写进 `SENSE_HTTP_ALLOWED_ORIGINS` |
| `SENSE_CHAT_DEFAULT_PERSONA` / `SENSE_CHAT_SYSTEM_PROMPT` | 否 | 节点级默认对话角色（`general` / `editorial` / `coding` / `research`，默认 `general`）或默认系统角色提示词；用户在控制台对话窗口切换「角色」时，按会话存储在 `chat_sessions.runtime_config` 并优先于节点默认值（平台人审与防注入护栏始终附加） |
| `SENSE_ACP_CLIS` / `SENSE_PI_RPC_ENABLED` | 否 | 逗号分隔启用本地 ACP CLI（如 `agy,opencode,grok,codex,claude`），或设 `SENSE_PI_RPC_ENABLED=true` 启用 `pi --mode rpc`（也可统一写在 `runtimes.local.json` 的 `localClis` 中）；仅在 HTTP 入口开启时创建 |
| `SENSE_IMAGE_API_KEY` / `SENSE_IMAGE_BASE_URL` / `SENSE_IMAGE_MODEL` | 否 | AI 封面（`POST /v1/covers`）的生图模型，默认 `qwen-image-3.0`，按张计费。不设 Key 时，若 `SENSE_LLM_*` 用的是百炼 Qwen 就沿用同一个 Key；都没有则返回 `503 runtime_unavailable` |

示例（占位值）：

```bash
SENSE_HTTP_PORT=8787
SENSE_NODE_ID=<runner-node-uuid>
SENSE_HTTP_PUBLIC_URL=https://<tunnel-or-node-domain>
SENSE_HTTP_ALLOWED_ORIGINS=https://<console-domain>
```

未配置 `SENSE_LLM_*` 但开启了 HTTP 入口时，只跑 Chat、不认领队列任务。队列入口的任务类型（`SENSE_WORKER_JOB_TYPES`）不允许包含 `chat_turn`，启动即报错。

## 自检与本地演示

```bash
npm run node:doctor             # 离线自检（校验核心变量、JSON 运行时配置、脱敏目录与本地 ACP/RPC 命令；零费用）
npm run node:doctor -- --probe  # 额外探活本地 /v1/health、各就绪厂商 GET /models，以及已就绪本地 CLI 协议握手（零模型调用费用）
npm run demo:harness
```

PGlite + 全量迁移 + fake LLM：场景 1 评估先失败后通过 → 直接写入稿件 v2 + `pending_review`；场景 2 三轮不过 → `blocked_needs_human`。若环境里配置了 `SENSE_LLM_*`，场景 1 改用真实模型（会产生费用）。

## 通知

IM 通知不在任务结束时内联发送：worker 主循环每 15 秒（`notifyIntervalMs`）调用 `list_pending_notices`，把需要人处理的任务、待批准和 Agent 提问发到来源会话（`intake_events.payload.reply_to`），发送成功后 `mark_notice_sent` 写 `notified_at`；发送失败不标记，下一轮重试。没有 IM 来源或本机没配该通道凭证的记录直接标记，不发送。
