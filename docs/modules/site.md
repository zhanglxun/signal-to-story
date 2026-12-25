# 读者站 sense-site

> 由旧 sense-site PRD、SPEC 和建设计划精简而来。运行与部署方法见 `sense-site/README.md`、`sense-site/docs/deployment.md`。

## 1. 定位

面向读者的独立站点：只读取**人工批准并显式发布**的内容快照。它是独立工程、独立部署，与 Console 不共享代码，但共用同一个 Supabase 项目（包括 Auth 和对象存储）。迁移统一放在 `supabase/migrations`。后台审核通过、发到外部平台，都**不代表**在站点上线。

## 2. 页面（导航最多两级）

菜单以[读者站 README](../../sense-site/README.md#菜单结构2026-12-22-定稿) 为准。真实模式通过 `npm run dev` 和 `npm run build` 启用。首页 `/`、全部内容 `/explore`、搜索 `/search`、栏目 `/browse/:code`、内容 `/content/:slug`。离线样例与真实模式隔离，真实接口报错不会回退到样例。

- [栏目字典](../../sense-console/src/config/site-channels.json)按编码保存名称、分组、布局、顺序与是否启用（`enabled`）。停用的栏目不进菜单、后台不能新选，已发布的旧稿仍可打开。两端独立构建，更新后同步到 [读者站副本](../../sense-site/src/config/site-channels.json)。根测试校验两份配置与 D1 编码列表。改名称或顺序无需迁移；增加合法编码需新迁移并更新对应校验。
- 内容分类只有一套，存 `source_categories`，三层：菜单分组 → 栏目（`default_channel` 为编码）→ 子类，在后台「栏目分类」页维护。读者站菜单暂时仍读 `site-channels.json`，未读这张表。没有栏目不能发布（数据库拦截）。已发布稿件页可筛选未归类内容。
- [首页配置](../../sense-site/src/config/home.json)的 headline、featured、topics、hidden 分别为有序候选头条、优先显示、专题和首页隐藏的已发布文档 UUID 列表。前三项合计最多配置 30 个不同 ID。空配置时主列表按发布时间倒序，侧栏显示最近一期日报与最新专题。每次修改配置需重新构建。隐藏不等同于下线。
- 日报和周报在发布时填写期刊日期，关联内容按编辑顺序显示。专题采用同一关联机制。详情批量读取当前仍可见的关联稿件。旧稿保留原地址和全部内容入口，未归类的视频与教程可按原格式展示。没有自动重发或批量改稿。

## 3. 边界

- **纳入**：公开阅读已发布的文章、专题、图文资源和音视频，浏览器本地收藏；人工发布与下线。
- **后置**：读者账号、注册可读、跨设备收藏、受限资源下载、支付、评论、SSR / SEO（首版是 SPA）。
- **读取状态**：首页、列表与详情读取 Supabase 已发布快照。无已发布内容时显示空状态，读取失败时提供重试。

## 4. 数据与权限（DB4）

- 站点直接读 `content_documents` 的发布列：`id, slug, published_revision, published_title, published_body, published_meta, published_at`。`published_meta` 存摘要、形式、封面、媒体与来源引用。
- `anon` 只被授予这些列的 SELECT，RLS 只放行 `published_at is not null` 的行；`select *`、草稿正文、审核意见一律拒绝。真实模式必填环境变量 `VITE_SITE_ORGANIZATION_ID` 只显示某个组织的内容。
- 发布只能经 `publish_document`：登录、`content.publish`、稿件为当前 approved 版本、并有绑定该版本的已批准 `publish_site` 请求（MD001 缺批准 / MD002 已过期）。发布把当前版本复制进发布列，之后改稿不影响线上；`unpublish_document` 清空 `published_at` 即下线。发布列只能由这些 RPC 写（触发器拦截直接更新）。
- 外部平台人工发布后用 `set_document_published_url` 回填链接，不抓数据。
- 测试：`supabase/tests/db/publish-document-db.test.ts`、`sense-site/src/test/db/site-permissions.test.ts`（真实迁移上的 anon 权限）。


## 5. 第二批发布顺序

1. 先在目标环境应用 [D1 迁移](../../supabase/migrations/20261221091119_site_channel_metadata.sql)，再启用新版控制台。旧函数会丢弃未知键。迁移只替换发布函数并重申授权，未新增表、列或索引。读者站部署需显式使用 live 构建和组织参数。
2. 发布面板提交 channel、tags（最多 10 个）、related_ids（最多 30 个）和期刊专用 issue_date。媒体可包含 audio。扩展快照必须匹配同组织、同文档、同版本、有效人工批准的 payload.site_meta，包含 slug 和完整规范化展示信息。历史请求没有这些键时只能沿用原有未扩展流程。新增关联不可跨组织、自引、重复或指向已下线稿件。
3. 在授权测试环境由编辑选稿、设置栏目、预览并提交审批。人工确认后检查详情、搜索、栏目、日报和专题，再试改稿、重新发布与下线。2026-12-21 已在当前关联项目应用 D1，核对函数、授权和原有快照，并用本地 live 前端验证真实读取。新栏目写入仍待人工批准、发布后验收。若前端回退，保留兼容迁移并暂停旧后台对扩展稿件的写入，避免还原旧函数导致元数据丢失。

## 6. AI 封面

- 入口：发布面板「AI 生成封面」→ 执行节点 `POST /v1/covers`（用户 JWT，每人每分钟 3 次）→ 先写 `agent_jobs`（`kind = cover_image`，不挂事项，因此不影响状态）→ 生图 → 用用户身份上传到公开桶 `site-covers/<组织>/` → 地址和替代文本填进表单。
- AI 只给候选图；封面随 `site_meta` 一起由人批准后才上线。每次生成按张计费，失败不自动重试。
- 画风写在 `workers/agent/covers/style.ts`，描述自 `sense-site/public/art`：扁平层叠山脊、橙红大太阳、米白云带、小黑鸟、披橙色斗篷的旅人背影、胶片颗粒；暖桃与青绿两套配色按稿件固定。比例 10:7，画面不出现文字。
- 模型配置见 `workers/agent/README.md` 的 `SENSE_IMAGE_*`。

## 7. 正文图卡与阅读引导

正文仍是 Markdown，存在 `published_body`。交互图卡写成 ` ```story-<类型> ` 代码块，里面只放 JSON 数据，标记、样式和动效都在 `src/components/story/`。文章里不能放 HTML 或脚本。

| 类型 | 用途 |
| --- | --- |
| `compare` | 逐行对照（以为 / 实际、以前 / 现在） |
| `bars` | 分组条形图，滚动到才展开 |
| `funnel` | 点阵逐关减少，可点任意一关停下 |
| `steps` | 时间线或几次尝试 |
| `switches` | 读者切换口径，合计跟着变。各项增减须能直接相加 |
| `route` | 选一个情况，看归哪一类 |
| `prompt` | 可复制的提示词 |
| `scene` | 用积木自由拼装：关系图、流程、时间线、分层、矩阵、两轴、折线、分段、点阵、对话、数字、代码，可并排、嵌套、切换、先猜再看 |
| `cards` | 正反面卡片，`section` 必须与正文某个二级标题完全一致 |

- 字段和长度上限以 `story-blocks.ts` 的校验为准，多余字段也算错。读者站不显示有错的图卡；控制台预览会说明原因，批量发布会拦下。这是界面检查，数据库不校验图卡。
- 这个目录在 `sense-console/src/components/story/` 有一份逐字相同的副本，供审核预览用（两个项目不共享代码）。改完一边要复制到另一边，`testing/story-parity.test.ts` 会检查。
- 二级标题达到 3 个时，文章页自动显示目录和阅读进度（`reader/reading-guide.tsx`）：宽屏在正文左边缘外侧显示刻度（与目录卡都右对齐到正文，跟随正文移动），悬停或键盘聚焦时弹出目录卡；窄屏和触屏用折叠目录。有 `cards` 时，每读完一节，卡片从正文中央飞入右下角卡堆。图卡与卡片使用首页头图的落日色系。收卡进度只在当前页面有效，不保存。
- 右下角工具条（`reader/reader-tools.tsx`）有回到顶部、阅读设置、笔记和「问星火」。选中正文里的一句话，可以就这句提问或记笔记。
- 阅读设置（字体、字号、栏宽、行距、底色、晚上自动夜读）存在浏览器；登录后同步到 Supabase Auth 的 `user_metadata.reading`，以较新的一份为准，不建表。专注阅读只在当前页面有效。
- 笔记只存当前浏览器，不跨设备。
- 「问星火」的界面对所有人显示，是否能问由接口判断，见 [chat.md 第 7 节](chat.md)。
- 系统开启“减少动态效果”时，动效关闭，直接显示最终状态。
