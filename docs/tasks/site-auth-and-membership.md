# 读者站账号登录与付费会员订阅方案

2026-12-24 · 衔接 [site-navigation.md](site-navigation.md) 第六、七轮确认方向与 [site-data-plan.md](site-data-plan.md)。

当前状态：**2026-12-24 已上线到远端库并实测通过**。第 8 批已执行；`membership-pay` 已部署；Auth 已开启注册、接入自定义 SMTP（腾讯企业邮，与 playground 同一套），两个邮件模板只发 6 位验证码，OTP 长度 6 位、有效期 600 秒，Redirect URLs 已加 `http://127.0.0.1:5197/**`。本地读者站 Live 实测：新邮箱验证码注册 → 自动建档（`reader`）→ 激活码兑换开通月度会员 → 重复兑换被拒 → 在线支付显示占位收款码，全部通过。尚未做：`payment-webhook` 部署与真实商户密钥、读者站正式域名（上线时加进 Redirect URLs）、`Site URL` 目前是 `http://localhost:3000`（待改成正式域名）。

---

## 1. 已实现并验证的能力

### 1.1 数据库层与上线脚本（Track A-v2）

- 迁移文件：[20261224100000_reader_membership.sql](../../supabase/migrations/20261224100000_reader_membership.sql)
- 上线脚本：[1.0.0-step8.sql](../../supabase/release/1.0.0-step8.sql)（前置版本断言为 `20261223101500`）
- **统一账号体系（不再单独建读者账号表）**：
  - 复用 `public.profiles` + `public.organization_members` + `public.organization_roles`；新增系统角色 `reader`（「读者」，仅含 `site.read` 标记，`is_assignable = false` 不进入后台创建账号下拉）。
  - 在 `organization_members` 上新增 `membership_expires_at`（会员到期缓存）和 `last_seen_at`（最近活跃）；后台管理员登录读者站时保留原有角色，同时可体验购卡与兑换码。
  - 收紧 `private.is_organization_member`、`private.can_view_profile` 与 `organization_members` 的 RLS：读者只能查看自己一行 `profiles` / `organization_members`，看不到其他读者、后台同事、组织或角色表。
- 新增 **3 张只读表**（`public` 共 **24 张表、0 个视图**；客户端角色均无直接写权限，`service_role` 对这 3 张表也无直接 `SELECT`/写权限，所有写入只走 `SECURITY DEFINER` RPC）：
  - `membership_plans`（支持任意 `plan_key`、0 元免费档与自定义多档付费套餐；默认初始化 `free` 0 元永久 / `monthly` 2900 分 30 天 / `annual` 26900 分 365 天；含可配置卡片权益清单 `benefits` 与结构化权益参数 `entitlements`）
  - `membership_orders`（统一账本：`alipay` / `wechat_pay` / `redemption_code` / `manual`；状态机 `pending` / `paid` / `expired` / `cancelled` / `refunded`；支持迟到到账与单账号最多 1 张 `pending`）
  - `membership_redemption_codes`（16 位防混淆码明文存库，后台掩码展示，支持单次/多次、生效期/过期/停用与并发原子核销）
- **13 个冻结 RPC**：
  - 读者端（`authenticated`）：`ensure_reader_account`、`create_membership_order`、`cancel_membership_order`、`redeem_membership_code`
  - 回调端（仅 `service_role`）：`fulfill_membership_payment`
  - 后台端（`authenticated`，`account.manage` / 套餐增改删需 `organization.manage`）：`admin_grant_membership`、`admin_confirm_membership_order`、`admin_close_membership_order`、`admin_revoke_membership`、`admin_create_redemption_codes`、`admin_disable_redemption_codes`、`admin_upsert_membership_plan`、`admin_delete_membership_plan`
- 统一有效期计算（`private.refold_membership`）：已支付订单按 `paid_at` 顺序叠加重算，过期自然失效（查询时对比 `now()`，不依赖定时任务）。
- 测试覆盖：[reader-membership-db.test.ts](../../supabase/tests/db/reader-membership-db.test.ts)（29 项 PGlite 用例）与 [release-step8.test.ts](../../testing/db/release-step8.test.ts)。

### 1.2 管理后台（Track B-v2 · `sense-console`）

- 位置：[sense-console/src/modules/members/](../../sense-console/src/modules/members/) 与统一账号页 [organization-accounts-page.tsx](../../sense-console/src/pages/organization-accounts-page.tsx)（遵循 `PageHeader`、`Table`、`IconAction`、`SelectionBar`、`PaginationBar`、`ConfirmDeleteDialog` 规范，服务端分页每页 20 条）。
- **统一「组织与账号」（`/system/accounts`）**：合并原读者会员列表进入组织与账号页（`/readers` 自动重定向到 `/system/accounts?group=reader`）；使用徽章明确区分 **管理员（Owner / Admin）**、**后台成员** 与 **读者**，支持按身份/会员状态/邮箱或昵称筛选，并直接办理会员开通/延期（弹窗打开及切换账号生成新幂等键、失败重试沿用同键）、跳转订单、撤销会员（展示影响订单与待退金额、必填原因）；「创建后台账号」下拉不包含 `reader`。
- 导航在「系统」模块「读者与会员」分组下保留三项（保持五个一级模块、两级菜单）：
  - **套餐与权益**（`/readers/plans`）：Owner（`organization.manage`）可新建/编辑/删除（无订单或激活码引用时）任意多档套餐与权益，配置价格（含 0 元免费档）、天数（0 元档可留空表示永久）、计费文案、角标、排序、推荐高亮、启停状态、最多 20 项卡片权益清单（支持增删排序）及读者站对比表 7 个标准权益字段；Admin 为只读查看。
  - **会员订单**（`/readers/orders`）：按状态/渠道/单号/账号过滤、标记已收款（核对「速睿森视」到账，可填外部单号）、取消/撤销退款（提示仅收回站内权益，系统不自动退款）；Owner 顶部提供「套餐与权益」快捷入口。
  - **激活码**（`/readers/codes`）：动态读取并展示数据库套餐名、支持按自定义套餐批量生成（1–500）并一键复制、默认掩码展示、单码复制、按批复制未核销码、勾选批量停用。
- 非后台成员拦截：[hasActiveOrganizationMembership](../../sense-console/src/services/organization-service.ts) 排除 `role = 'reader'`，与 [require-auth.tsx](../../sense-console/src/features/auth/require-auth.tsx) 配合将读者账号拦截至 `/forbidden`（主按钮为退出登录）。角色管理页将 `reader` 状态展示为「读者站注册」。

### 1.3 读者站闭环（Track C-v2 · `sense-site`）

- **双客户端严格隔离**（[supabase.ts](../../sense-site/src/lib/supabase.ts)）：
  - `getSiteSupabase()` 始终匿名（`anon`，`storageKey: "sense-site.public-anon"`），读取公开文章与启用套餐。
  - `getReaderAuthSupabase()` 仅管理读者会话（`pkce`，`storageKey: "sense-site.reader-auth"`）；订单与档案查询显式带 `.eq("user_id", user.id)`，防止管理员登录读者站时因 `account.manage` 读到他人订单。
- **6 位邮箱验证码登录**：只使用 6 位 OTP 验证码（不做密码登录，邮件不放登录链接）；登录后通过 React Query 调用 `ensure_reader_account` 自动建档（**不在 `onAuthStateChange` 内直接调 Supabase**）；昵称写入 `profiles.display_name`；建档失败时保留已登录态并提供重试按钮。
- **会员与订单闭环**（[sense-site/src/features/membership/](../../sense-site/src/features/membership/)）：
  - 全动态读取 `membership_plans` 所有启用套餐（卡片、价格、天数、权益清单与权益对比表列随数据库配置动态生成；拉取失败时仅展示参考价并禁用购买按钮）。
  - 个人中心展示真实等级、到期日、剩余天数（基于 `server_now` 偏移）、7 天内续费提醒与最近 10 条订单/核销记录。
  - 会员中心提供独立激活码兑换入口（不要求先选套餐，`MB105` 自动刷新会员状态）、待支付订单刷新恢复、支付宝/微信真实下单（`pending` 15 分钟服务器倒计时、每 4 秒及窗口聚焦轮询至 `paid` 或超时）。
  - 收款主体为 **「速睿森视」**，发票文案统一为 **「暂不支持开票，后续开放后另行通知。」**，未交付权益如实标为「筹备中 / 规划中」。
  - 离线演示模式（Demo）保留「体验读者」与测试码 `SPARK`，零网络请求。

### 1.4 支付 Edge Functions（Track D · `supabase/functions`）

- 纯函数适配器：[supabase/functions/_shared/payments/](../../supabase/functions/_shared/payments/)（微信 Native v3 签名与 AES-256-GCM 解密、支付宝当面付 RSA2 验签与字符串 `yuanToCents` 精确转分），含 66 项单测。
- 入口函数：[membership-pay](../../supabase/functions/membership-pay/index.ts)（`verify_jwt = true`，用用户 JWT 查本人订单，下单/查单；未配密钥返回 `503 PAYMENT_NOT_CONFIGURED`）与 [payment-webhook](../../supabase/functions/payment-webhook/index.ts)（`verify_jwt = false`，验签后直接调 `fulfill_membership_payment`，不直查表；异常冲突 `MB201`/`MB202`/`MB203` 返回非 2xx 并记录日志）。
- 详细 Secrets 清单见 [supabase/functions/README.md](../../supabase/functions/README.md)。

---

## 2. 上线前 Supabase Dashboard 必配清单

当前仓库 [supabase/config.toml](../../supabase/config.toml) 的本地 Auth 配置已同步；**远端控制台**需按下列 8 项逐一确认：

1. **Email Provider** 开启，且 **Allow new users to sign up** 开启。
2. **Confirm email 必须开启**（否则他人可用别人的邮箱加密码抢先注册并直接视为已确认）。
3. 配置**自定义 SMTP**，关闭邮件服务商的链接追踪，再上调每小时发信上限。
4. **Magic link or OTP** 和 **Confirm sign up** 两个邮件模板**都只放 `{{ .Token }}`**，**不要放 `{{ .ConfirmationURL }}`**（避免邮件安全扫描提前消费链接及 PKCE 跨端失效）。
5. 验证码长度设为 **6 位**，有效期设为 **600 秒**（注意该有效期也会作用于后台密码重置邮件）。
6. **`Site URL` 保持后台域名不变**；将读者站正式域名与 `http://127.0.0.1:5197/**` 加入 **Additional Redirect URLs**。
7. **匿名登录保持关闭**。
8. **暂不开 CAPTCHA**（Auth 服务端全局生效，当前后台登录未传 token，开启后可能会一起被拦住）。

> 已知限制：已注册为读者站的邮箱不能再通过后台「创建账号」建为组织成员（会返回 409）。后台账号请使用独立邮箱。

---

## 3. 上线与手工走通步骤

1. **只读预检远端迁移版本**：查询 `supabase_migrations.schema_migrations` 最大版本。`1.0.0-step8.sql` 要求正好为 `20261223101500`；若不符，**立即停下对账**，不要直接执行 `db push`。
2. **备份后单事务执行** `supabase/release/1.0.0-step8.sql`，核对 `public` 共 **24 张表**、**3 张新表** RLS 已开、`membership_plans` 含 `free`（0 元永久）/ `monthly`（2900 分 30 天）/ `annual`（26900 分 365 天）三档，`organization_roles` 已添加 `reader` 角色。
3. **部署两个 Edge Functions**（`membership-pay`、`payment-webhook`），即使暂不配商户密钥，也必须先部署 `membership-pay`，以便未配密钥时稳定返回 `503 PAYMENT_NOT_CONFIGURED` 让前端展示占位收款码。
4. **部署后台 `sense-console`** → 完成第 2 节 Supabase Auth 配置 → **部署读者站 `sense-site`**（live 构建）。
5. **手工走通闭环**（按顺序验收）：
   - 全新邮箱与已注册邮箱均收到 6 位码并成功登录；后台「组织与账号」出现该账号并带「读者」徽章，管理员仍带「管理员」徽章；读者账号尝试登录后台会被拦截至 `/forbidden`。
   - Owner 在「套餐与权益」新增自定义档位（如季度 79 元 / 90 天），刷新读者站会员中心应立即出现该档位与权益对比列。
   - 后台生成 2 个月度激活码：依次兑换应叠加到 60 天，重复兑换被拒。
   - 并发抢码（真实两浏览器/客户端同时提交同一单次码）：只能一人成功，库内已用次数为 1。
   - 读者站创建支付宝/微信订单（显示订单号、15 分钟倒计时和占位码）；后台「标记已收款」后读者页数秒内变为已开通。
   - 让订单超时后再后台标记收款，仍可正常开通（迟到到账）。
   - 后台延期、撤销单笔、撤销全部，核对读者站到期日同步重算。
   - 登录读者访问文章、搜索、栏目与游客一致；用读者 JWT 请求执行节点 `/v1/covers` 应被拒绝。

---

## 4. 已知后续待办

- **真实二维码渲染**：接入真实支付商户密钥前，需批准在 `sense-site` 引入二维码渲染库并接入 [payment-qr.tsx](../../sense-site/src/reader/payment-qr.tsx)（目前若返回文本链接会显示链接与复制按钮；返回图片 data URL 可直接显示）。
- **会员专属正文数据层隔离**：目前所有已发布文章仍对 `anon` 公开。正式开放会员专属正文前，需新增受限列/存储（如 `published_member_body`、`published_member_media`）与鉴权 RPC（如 `get_member_entry`），并同步隔离搜索、音视频地址、字幕与「问星火」检索，**严禁仅靠前端遮罩**。
- **新建组织默认套餐与角色**：迁移仅给执行时已存在的组织插入 `reader` 角色与 `free` / `monthly` / `annual` 三档套餐；未来若支持新建组织，需补充触发器或建档 RPC。

---

## 5. 等待后续提供的 4 项信息（均不阻塞激活码闭环测试）

1. **SMTP 服务账号**与**读者站正式域名**（公开上线邮箱验证码登录前需要）。
2. **主理人微信或邮箱**（用于占位收款页的人工对接联系方式）。
3. **「速睿森视」工商登记全称**（需与支付宝/微信商户主体一致）。
4. **支付宝（当面付）与微信支付（Native v3）商户参数**（通过 Supabase Edge Function Secrets 注入，勿提交进代码仓库）。
