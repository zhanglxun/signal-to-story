# 迭代 1：打磨与优化（0.5.0 之后）

> 2026-11-25 · 状态：**进行中**。0.5.0 已合并进 `main` 并上线（见 [../status.md](../status.md)）。本轮以打磨与优化为主，不做大的结构调整。完成一项就把结论写进对应模块文档并从本清单划掉；全部完成后删除本文。

## 1. 第一优先

| # | 事项 | 完成标准 |
| --- | --- | --- |
| 1.1 | **人工验收的问题**：用户在线上控制台完整验收后反馈的问题逐条修复 | 每条问题有修复提交（能写测试的带回归测试），用户复验通过 |
| 1.2 | **部署与启停命令**（用户 2026-11-25 确定；**暂不做常驻后台**，不配 launchd / 开机自启） | 见第 2 节（`workers/agent` 执行节点启停 `node:start/stop/restart/status/logs` + Compose/systemd 模板已落地，视频 worker 与控制台发布脚本待补） |

## 2. 部署与启停命令（1.2 细化）

- **执行节点**：根目录 `npm run node:start | node:stop | node:status | node:logs`（命名可在实现时微调）。
  - `start`：从 `workers/agent/.env.local`（或 `SENSE_ENV_FILE` 指定的文件）加载变量，不打印任何值；后台启动 `worker:agent`，记录 PID 文件与日志文件（放在仓库外或已忽略的目录）；已在运行时提示而不重复启动。
  - `stop`：发送 `SIGTERM`，等待进行中的回合落库后退出（worker 已支持优雅退出），超时再提示。
  - `status`：进程是否在运行 + 只读查询本节点 `last_seen_at`、`supports_http_sse`、运行时数量；`GET /v1/health` 是否可达。
  - `logs`：跟随日志尾部。
  - 视频 worker 同样提供一组（或 `node:start --video`）。
- **控制台 / 读者站发布**：一条命令完成 `ci → build → 上传替换 → 服务器端自检`；目标主机与路径从本机未提交的配置读取，不进仓库。
- 约束：脚本不写密钥、连接串、项目 ID、个人路径；只用 Node 或 POSIX shell，不引入进程管理依赖；`workers/agent/README.md` 同步改为以这些命令为准。

## 3. 待用户决定

| 事项 | 选项 | 影响 |
| --- | --- | --- |
| 公网节点方式 | 隧道（如 Cloudflare Tunnel，节点留在本机）/ 云端容器 | 手机 `/h5/chat`、其他电脑能否用 Chat；决定后配 `SENSE_HTTP_PUBLIC_URL`、生产 CORS |
| 生产 CORS 是否继续放行 `localhost` | 保留（本机调试方便）/ 关闭 | `entry/http.ts` 目前对 `localhost` / `127.0.0.1` 任意端口放行 |
| 是否在数据库层禁止手工入队 `chat_turn` | 禁止 / 维持现状（节点侧已校验会话所有人） | 影响 `agent-jobs-mvp-db.test.ts`，需新迁移批次 |

## 4. 打磨候选（按需挑选，未排序）

- **Chat**：真实模型下的停止、重新生成、工具调用与权限确认走查；接入 DeepSeek 运行时并在 1.5.2 上复测 spike 五项（[../modules/chat.md](../modules/chat.md) 6.2）；`opencode` ACP 真机验证并记录最严格的沙箱参数；`node_whoami` RPC 去掉 `SENSE_NODE_ID` 手填；按用户 / 组织的日累计预算。
- **前端**：R4 按域重组与看板；mock 页（角色、场景、画布、脚本、仪表盘）标为演示或下线；逐页真实浏览器走查。
- **执行面**：出稿 `LlmClient` 切到 `pi-ai` 并对比出稿结果；视频 worker 改用节点令牌、去掉 `service_role`。
- **运维**：线上库定期结构 / 数据备份流程（目前没有库内快照）；Edge Functions 同步部署与 `im-webhook` 真机联调。
- **读者站**：用户决定上线时间后部署，并完成「发布到读者站」验收项。
