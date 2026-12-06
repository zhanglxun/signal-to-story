# 出稿信源准备与事实评估改造计划

> Signal to Story · 2026-12-06（珀斯时间）· 1a 已于 2026-12-06 实施并用 NocoBase 重放验证；1b 与第二阶段待评审

先修复普通出稿没有读取链接正文的问题。第一阶段复用现有任务字段和抓取步骤，**无需数据库迁移**。第二阶段如需让同一事项的多篇稿件自动共享信源，再用独立迁移扩展节点接口，继续使用现有表和 JSON 字段。

## 故障与运行证据

2026-12-06 12:14:07，事项「NocoBase Core」的母稿任务 `295e3ddf` 入队。worker 成功组装上下文，运行了四轮生成、预检和模型评估。13 条持久化步骤里有一条 `context`、四条 `generate`、四条预检和四条模型评估，没有 `fetch` 或 `persist`。12:16:24，任务进入 `blocked_needs_human`，错误码 `max_rounds`，事项进入等待，稿件未写入新版本。

| 环节 | 记录显示 |
| --- | --- |
| 信源 | 一条收件箱记录，包含简短简介和 GitHub README 链接。README 正文未进入上下文。 |
| 生成和预检 | Qwen 四次生成成功。四次规则预检均通过。预检覆盖篇幅、风格等基础规则。 |
| 模型评估 | DeepSeek 四次均给出 75 分，每次只有 `fact_grounding` 未通过。前三轮仍有技术栈、数据库、协议和部署等未经信源支持的陈述。第四轮仍把「支持私有化部署」写成确定事实。 |
| 网关 | 任务 ID 出现在 44 条网关记录中，均返回 HTTP 200。该筛选覆盖日志正文含任务 ID 的请求。四轮失败的直接原因来自任务步骤和终态。 |

## 设计缺口

> 2026-12-06 评审已对照代码核实以下各条（行号为评审时版本）。

1. **抓取取决于入口（主因）。** `enqueueContentDraftJob` 的 payload 只有 `document_id / instruction / platform`，没有 `fetch_source`；速记自动出稿由 SQL 写入 `fetch_source`。worker 在 `loadFetchedSource` 里先判断 `payload.fetch_source !== true` 就返回，因此普通出稿即使事项有链接也不抓。[普通出稿入队](../../sense-console/src/services/agent-job-service.ts) · [速记自动出稿](../../supabase/migrations/20261205100000_capture_fields.sql) · [抓取入口](../../workers/agent/entry/queue.ts)
2. **生成器不遵守「缺证据就标 [待核实]」（次因）。** 规则其实已经存在：Context Pack 第 4 条要求未经信源支持的陈述标注 `[待核实]`，`fact_grounding` 也接受这种写法。只有简介时，一篇范围收窄、显式标注的稿件本可以通过。Qwen 连续四轮带着评估反馈仍写出确定陈述，说明问题不只在缺料：生成器服从度和反馈的具体程度也要改。即使抓到 README，超出 README 的说法（例如部署方式）仍会复现同样的失败。[Context Pack](../../workers/agent/loop/context-pack.ts) · [评估清单](../../workers/agent/loop/llm-evaluator.ts)
3. **缺证据和改稿走同一条分支。** 评估失败后，循环只把 `revisionInstruction` 和旧稿交给生成器，证据不变，最终以笼统的 `max_rounds` 结束，掩盖了缺料原因。[出稿循环](../../workers/agent/loop/loop-controller.ts)
4. **补料后无法重新发起。** 幂等键是 `content_draft:{稿件}:r{版本}:{创作要求摘要}`，只有旧任务为 `failed / cancelled` 时才换新键。本次任务是 `blocked_needs_human`，同一稿件、同一要求再点一次会直接拿回这条挂起的任务；补充信源不改变稿件版本，也不改变键。[任务服务](../../sense-console/src/services/agent-job-service.ts)
5. **只取一条信源。** `node_draft_context` 按 `created_at` 取事项最早的一条收件箱记录（`limit 1`），后补的链接不会进上下文。改这一点需要迁移，归入第二阶段；第一阶段只处理这一条链接。[节点出稿上下文](../../supabase/migrations/20261126100300_retire_v1.sql)
6. **GitHub 页面按普通 HTML 处理。** 抓取器把整页 HTML 转成纯文本并截到 12 000 字符（`FETCH_LIMITS.maxTextChars`），仓库页的导航、文件列表会挤占 README 正文，且不记录是否截断。

7. **本机代理下所有抓取都会被拦截（实施时发现）。** worker 跑在本机，本机代理为 fake-IP 模式，所有域名都解析到 `198.18.0.0/15`，SSRF 校验视为保留地址拒绝。即使打开抓取，结果也是 `blocked_address`。已加可选的 `SENSE_FETCH_FAKE_IP=doh`：先经 DNS-over-HTTPS 核实真实地址为公网再连接。

## 第一阶段：普通出稿自动准备证据（零迁移）

分两步交付。1a 修复主因并可单独上线；1b 在 1a 用 NocoBase 回归验证后再做。

### 1a 必做

| 位置 | 改动 |
| --- | --- |
| `workers/agent/entry/queue.ts` | `content_draft` 只要信源有 URL 就抓取，不再依赖 `payload.fetch_source`（保留该字段兼容旧数据，不再作为开关）。沿用现有 round 0 `fetch` 步骤、续跑复用和失败降级为仅简介。 |
| `workers/agent/fetch-source.ts` | 识别 `github.com/{owner}/{repo}`（及 `/blob/{ref}/README*`、`/tree/{ref}`）链接，改走 GitHub 公开 API 取 README 原文（`/repos/{o}/{r}/readme`，带 `ref` 时按 ref），记录文件路径和 blob `sha`。通用路径仍走原逻辑。两条路径都沿用地址校验、重定向、超时、体积上限，并在结果中返回 `truncated`。 |
| `fetch` 步骤 `output` | 增加 `truncated`、`content_sha256`、`fetched_at`，GitHub 来源另加 `repo`、`path`、`sha`。正文仍标 `trust: "untrusted"`，只进不可信区。 |
| `workers/agent/loop/`（纯逻辑） | `fact_grounding` 未通过时，下一轮生成提示要明确要求：逐条删除或标注评估指出的无依据陈述，不得换一种说法保留；信源薄时缩小稿件范围而不是补全背景。终止时若最后一轮只有 `fact_grounding` 未通过，错误码用 `source_insufficient`（`error_code` 为自由文本，无需迁移），消息列出评估指出的缺证据陈述。 |
| `sense-console/src/services/agent-job-service.ts` | `blocked_needs_human` 与 `failed / cancelled` 一样允许生成新键重新发起（仍先检查是否有进行中的任务）；重复点击仍复用进行中的那一条。 |
| 任务详情（控制台） | 展示 `fetch` 步骤：抓取地址、标题、是否截断、GitHub 版本，或失败原因；`source_insufficient` 显示为「信源不足」并列出待核实项。 |

### 1b 待 1a 验证后另行评审

- 评估器输出区分「与证据矛盾」「缺少证据」「评估器异常」，循环按类型分支。
- 至多一次定向补抓：只处理评估或用户明确给出的公开链接。`loop/` 不能联网，需要在 `loop/` 内新增取证接口、由 worker 实现；补抓步骤与 round 0 的 `fetch` 需区分轮次（`agent_job_steps` 有 `unique (job_id, round, step_kind)`）。「同一官方来源中可定位的缺项」等于开放式爬取，先不做。

不在第一阶段范围：创作要求里粘贴的链接、事项上的第二条及以后的信源（见缺口 5）。

第一阶段复用现有 `fetch`、`check` 和 `blocked_needs_human`。原始速记留在收件箱，证据快照随任务保留，稿件仍通过现有节点 RPC 写入草稿。审批和发布继续由人工操作。

## 第二阶段：同一事项的信源复用

当母稿、平台稿和新任务需要自动共享材料时，将来源元数据、版本和快照引用保存至 `work_items.brief.source` 的约定子字段。`brief.reading` 保存精读、带出处的证据摘录和待核实项。第一阶段的任务快照作为审计记录。第二阶段需要明确快照引用的保留期和读取权限，确保历史任务清理后仍可定位跨任务使用的证据。[现有事项字段设计](read-to-publish.md)

拟用独立 SQL 迁移扩展节点上下文读取和增加专用写入 RPC。写入校验组织、事项、任务归属及有效租约，只更新约定的机器字段，保留人工内容，以内容指纹去重并避免并发覆盖。沿用第 7 批已经上线的 512 KB Brief 上限。数据库主表、列、RLS 总体结构和 Mandate 审批门禁沿用现状。上线前验证旧 worker 对接口变更的兼容性。

## 验收与上线

- **NocoBase 回归。** 从普通稿件页发起新的测试任务。能看到实际抓取的 README、对应版本和是否截断，且生成与评估使用同一份 `fetch` 步骤。以稿件受证据支持并写入草稿，或在确实缺少关键材料时报告具体缺项为验收结果。原故障任务保留供对照。
- **故障与续跑。** 覆盖链接不可访问、正文被截断、外部文本带有指令、无链接、worker 中断续跑、挂起后重新发起和重复点击。验证续跑复用原 `fetch` 步骤，重新发起会重新抓取，重复请求不会写出两份稿件版本。（1b 另加补抓上限的测试。）
- **工程门禁。** 运行 worker 和控制台相关类型检查、lint、测试与构建，环境支持时跑真实入口 E2E。第二阶段另加节点权限、过期租约、并发合并和跨组织隔离的数据库验证。
- **发布与回退。** 第一阶段先在受控环境验证 worker 和控制台的组合行为，再用一条普通出稿观察抓取成功率、缺料原因、模型轮次与耗时。出现回归时回退本批 worker 和控制台版本，保留任务步骤供定位。第二阶段单独评审迁移及接口回退。

## 请 OPS 评审的决定

1. 是否同意先发布 1a（零迁移），并将这次 NocoBase 任务作为验收基线。
2. 是否同意 1b（失败分类、最多一次定向补抓）在 1a 验证后单独评审。
3. 是否在第一阶段稳定后再实施事项级信源共享（含多条信源）。若需要提前实施，请一并确定快照保留期、读取权限和 SQL 发布窗口。
