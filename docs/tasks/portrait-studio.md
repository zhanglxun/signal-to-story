# 影像 · 人物写真工坊（Phase 1 实施设计）

> 2026-12-27 · 状态：**Phase 1 代码与本地自动化门禁全部通过（DB-D19），待推送分支、应用迁移并做本机 CLI 真机验收**。参考 Skill：[`wenyachen/ai-wedding-photo-skill`](https://github.com/wenyachen/ai-wedding-photo-skill)（代码与文案 MIT；示例人物图不含肖像授权，正式样图须自生成替换）。完成后将稳定结论并入对应模块文档并删除本文。

## 1. 目标与分期边界

- **Phase 1（本轮落地）**：在**管理后台（`sense-console`）+ 本机执行节点（`workers/agent`）+ 现有数据库（0 新表）与七牛云图床**跑通完整接单与制作闭环，人工交付成品。
- **Phase 2（暂缓，后续迭代）**：
  - `sense-site` 客户免登录 H5 自助上传与取图页（`/photo/:token`，直接读取后台订单结果）；
  - 邮件自动交付（独立业务发信通道；Supabase Auth 当前的腾讯企业邮 SMTP 仅用于登录验证码）。

## 2. 后台导航与页面（`sense-console`）

- 保持左侧 **5 个一级模块**不变，将 `视频`（`video-production`）改名为 **`影像`**，下设两个二级分组：
  - **视频制作**：剧本构造、分镜设置、角色设定、场景建模、画布创作（原有 5 项不变）。
  - **人物写真**：仅 **2 个菜单**：
    1. **客片订单**（`/portrait/orders`）：接单列表、新建客单、状态与渠道筛选、搜索。
    2. **风格库**（`/portrait/styles`）：管理内置 9 套婚纱风格及后续扩展人像风格。
- **写真制作台**作为客片订单详情页（`/portrait/orders/:orderId`）承接全部生产工作：
  - 客户主体与多图参考照上传（支持单人/双人/多人/宠物按角色分组，登记入 `assets` 并挂接至订单）；
  - 选择风格、画幅与目标张数，调度本机 `gemini` / `codex` / `agy` CLI 生成 8 列导演分镜表与 6 项多样性检查；
  - 试拍单帧 / 批量生成全套成片（自动上传七牛云并登记入 `assets`），同时支持按模型一键复制提示词与手动上传成片回填；
  - 人工选片审核、自动合成 3×3 九宫格预览图、下载成品并标记已交付。

## 3. 数据库复用与字段定义（0 张新表，DB-D19）

不新增任何业务表（public 维持 **24 张表、0 个视图**），仅对 4 张现有表做向后兼容的增量字段与约束扩展（同步记录于 [../database.md](../database.md) `DB-D19`）：

### 3.1 `assets`（媒体资产台账 — 沿用 `video_studio` 先例）

- **约束扩展**：`assets_asset_type_check` 扩展为 `('character', 'scene', 'prop', 'sound', 'style', 'video_studio', 'portrait_studio')`。
- **隔离规则**：「知识 → 素材资产」页默认只展示人工资产类型（排除 `video_studio` 与 `portrait_studio`，下拉切换时仍可按类型查看），避免客户照片污染日常素材库。
- **`asset_type = 'portrait_studio'` 字段约定**：

| 字段 | 含义与取值约定 |
| --- | --- |
| `asset_type` | 固定 `'portrait_studio'`（系统/制作台受管，不出现在人工新建资产下拉） |
| `category` | `'ref_photo'`（客户上传的参考照）、`'frame_output'`（分镜生成/回填成片）、`'contact_sheet'`（3×3 九宫格预览图） |
| `media_type` | 固定 `'image'` |
| `name` | 可读名称，如 `订单号-新娘-参考照1`、`订单号-第03帧-成片` |
| `cloud_url` | 七牛云公开读取 URL（`https://<QINIU_PUBLIC_DOMAIN>/<key>`） |
| `thumbnail_url` | 缩略图或同 `cloud_url` |
| `local_path` | 七牛云对象路径 `qiniu://<bucket>/<key>`（用于后续定位清理或核对） |
| `metadata` | `jsonb`，结构：`{ "order_id": uuid, "order_no": string, "subject_id"?: string, "subject_role"?: string, "frame_index"?: number, "qiniu_key": string, "source": "upload" \| "cli" \| "manual_backfill" \| "contact_sheet", "cli_key"?: string }` |

### 3.2 `prompt_examples`（提示词与风格库）

- **新增字段**（全部向后兼容，已有记录默认 `'general'`）：

| 字段 | 类型与约束 | 含义 |
| --- | --- | --- |
| `usage_type` | `text not null default 'general' check (usage_type in ('general', 'portrait_style'))` | 区分普通提示词图例与写真风格库；「知识 → 提示词与图例」默认查 `'general'`，「影像 → 风格库」只查 `'portrait_style'` |
| `style_key` | `text`（同组织内 `portrait_style` 唯一：`unique (organization_id, style_key) where style_key is not null`） | 风格稳定标识，如 `japanese-film-natural` |
| `style_meta` | `jsonb not null default '{}'::jsonb` | 结构化风格参数：`{ "mood", "setting", "palette", "light", "wardrobe", "camera_language", "avoid", "default_aspect_ratio", "default_frame_count", "shot_recipe" }` |

- 既有字段映射：`title` = 风格中文名、`prompt_text` = 风格主指导提示词、`negative_prompt` = 禁忌项（Avoid）、`example_image_url` / `example_asset_id` = 风格九宫格预览图、`status` = `'curated'`（可用）/ `'inbox'`（草稿）/ `'archived'`（停用）。

### 3.3 `membership_orders`（统一订单表 — 按 `order_kind` 分类隔离）

- **菜单严格分开**：`系统 → 读者与会员 → 会员订单`（`/readers/orders`）只查 `order_kind = 'subscription'`；`影像 → 人物写真 → 客片订单`（`/portrait/orders`）只查 `order_kind = 'portrait'`。
- **新增字段与约束调整**：

| 字段 | 类型与约束 | 含义 |
| --- | --- | --- |
| `order_kind` | `text not null default 'subscription' check (order_kind in ('subscription', 'portrait'))` | 订单大类：周期虚拟会员 vs 一次性交付写真（未来其他交付类继续加枚举） |
| `fulfillment_status` | `text`（订阅单为 `null`；写真单为 `'pending_input' \| 'planning' \| 'generating' \| 'in_review' \| 'delivered' \| 'cancelled'`） | 交付履约进度，与支付状态 `status` 解耦 |
| `fulfillment_payload` | `jsonb not null default '{}'::jsonb`（限 256KB） | 客单结构化数据（见下方 schema） |
| `user_id` / `plan_key` / `duration_days` | 列改为可空，但 `membership_orders_shape` CHECK 强制 `order_kind = 'subscription'` 时三者必须非空且满足原全部会员周期规则 | 外部闲鱼/淘宝客单无需注册读者账号即可建单 |
| `channel` | 扩展为 `('alipay', 'wechat_pay', 'redemption_code', 'manual', 'xianyu', 'taobao', 'wechat')` | 支持闲鱼、淘宝、微信等接单渠道 |
| `order_no` | 约束扩展为 `^(S\|P)[0-9]{14}[0-9A-F]{8}$` | `S...` 会员订单、`P...` 写真订单 |

- **`fulfillment_payload` JSON 结构**：
  ```json
  {
    "customer_name": "张小姐",
    "customer_contact": "闲鱼昵称/微信",
    "customer_email": "optional@example.com",
    "style_example_id": 12,
    "style_key": "japanese-film-natural",
    "style_title": "日系胶片自然风",
    "frame_count": 9,
    "aspect_ratio": "3:4",
    "target_model": "codex",
    "requirements": "保留男方细框眼镜，自然肤质",
    "creative_brief": "...",
    "diversity_check": { "passed": true, "issues": [] },
    "subjects": [
      {
        "id": "sub_1",
        "role": "新娘",
        "note": "长发",
        "assets": [{ "asset_id": 101, "url": "https://...", "qiniu_key": "...", "name": "正脸.jpg" }]
      }
    ],
    "frames": [
      {
        "index": 1,
        "story_beat": "清晨门廊问候",
        "shot_size": "环境大景",
        "composition": "门框构图",
        "action": "两人牵手走出老宅木门，一人回头微笑",
        "expression_gaze": "自然大笑，视线看对方",
        "camera_foreground": "35mm平视，前景虚化绿植",
        "location_prop": "木门老巷、手捧花",
        "prompt": "...",
        "negative_prompt": "...",
        "status": "succeeded",
        "outputs": [{ "asset_id": 201, "url": "https://...", "qiniu_key": "...", "created_at": "...", "source": "cli" }],
        "selected_asset_id": 201
      }
    ],
    "contact_sheet": { "asset_id": 210, "url": "https://...", "qiniu_key": "..." },
    "delivered_at": null,
    "delivery_note": ""
  }
  ```
- **安全与权限**：
  - `private.refold_membership`、`private.membership_snapshot`、`membership_orders_one_pending_key` 限定 `order_kind = 'subscription'`；
  - 新增受控 RPC：`create_portrait_order`、`update_portrait_order`、`delete_portrait_order`（仅草稿/取消单）、`enqueue_portrait_job`、`node_portrait_order_context`、`node_save_portrait_plan`、`node_save_portrait_output`；
  - 权限校验放行持有 `content.manage` 或 `account.manage` 的成员操作写真订单（读权限放行 `content.view` 或 `account.manage`）。

### 3.4 `agent_jobs` & `agent_job_steps`

- `agent_jobs.kind` 扩展增加 `'portrait_plan'`（AI 导演分镜与多样性检查）与 `'portrait_generate'`（按帧或全套直出生图 + 可选九宫格合图）。
- `payload` 包含 `{ "order_id": uuid, "cli_key": "gemini" | "codex" | "agy", "frame_indexes"?: number[], "target_node_id"?: uuid }`。

## 4. 存储与本地 CLI 执行架构

1. **七牛云图床**：扩展 [supabase/functions/storage-upload-token/index.ts](../../supabase/functions/storage-upload-token/index.ts) 白名单 `purposeFolders`（`prompt_example`、`portrait_style`、`portrait_ref`、`portrait_output`、`portrait_sheet`），保持 300 秒上传签名时限与 `insertOnly: 1`；同时支持本机 `runner_nodes` 通过 `x-node-token` 校验申请 300 秒短期上传凭证直传七牛。
2. **Skill 沉淀**：[workers/agent/skills/ai-wedding-photo/](../../workers/agent/skills/ai-wedding-photo/) 存放精炼后的 `SKILL.md`、`references/styles.md`、`references/shot-direction.md`、`references/model-adapters.md`、`scripts/make_contact_sheet.py`（不混入写作规范 `knowledge-base/`）；`workers/agent/loop/portrait/` 封装纯逻辑的 9 风格目录、分镜校验、6 项多样性检查与 5 模型适配器。
3. **本机 CLI 执行**：
   - 在 `workers/agent/drivers/` 补充 **`gemini` CLI 驱动**（`gemini -p ... --output-format stream-json`），与现有 `codex`（`codex-jsonl`）、`agy`（ACP）并列。
   - 认领 `portrait_plan` / `portrait_generate` 任务后创建 `0700` 临时工作目录，拉取参考照至 `refs/`、注入 `skill/` 与 `order.json`、执行指定 CLI（严格环境白名单，不透传平台密钥），读取 `outputs/plan.json` 或 `outputs/frame-*.png`，直传七牛后通过 `node_*` RPC 登记 `assets` 并更新订单 `fulfillment_payload`，最后清理临时目录。
