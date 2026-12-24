# Edge Functions

仅在浏览器不能安全执行的场景使用，例如账号管理、第三方密钥调用、Webhook 签名验证或需要受信任权限的 Agent 回调。

## `admin-create-account`

- 要求有效 Supabase 用户 JWT。
- 从 `organization_roles` 校验调用者具备 `account.manage`，并满足目标角色的分配权限。
- 只有 `owner` 可以创建另一个 `owner`。
- 服务端调用 Auth Admin API 并自动确认邮箱，不走验证码流程。
- 同步建立 `profiles`、`organization_members` 和 `audit_events`；任一步失败会删除刚创建的 Auth 用户进行补偿。

## `qiniu-upload-token`

- 要求有效 Supabase 用户 JWT 与目标组织的 `content.manage` 权限。
- 从 Edge Function Secrets 读取 `QINIU_ACCESS_KEY`、`QINIU_SECRET_KEY`、`QINIU_BUCKET`、`QINIU_PREFIX` 与 `QINIU_UPLOAD_HOST`；浏览器永不读取长期密钥。
- 为单个组织、单个对象键签发五分钟有效的七牛上传凭证；提示词图例对象键采用 `signal-story/prompts/{uuid}.{ext}`。

## `storage-upload-token`

- 公共对象存储凭证入口；目前适配七牛，后续 OSS、COS、R2 复用此入口。
- 请求只能传受服务端白名单约束的 `purpose`，而不是任意对象路径；当前 `prompt_example → signal-story/prompts/`。

## `content-draft`

- 要求有效用户 JWT 与目标组织的 `content.manage` + `agent.dispatch` 权限。
- 仅保留队列模式（同步写 `content_ai_proposals` 已在 DB2c-3 下线，显式传 `mode: "sync"` 返回 `410`）：以调用者身份调用 `enqueue_agent_job` 写入幂等的 `agent_jobs`（`content_draft`），立即返回 `job_id`；由 `workers/agent` 执行生成—评估循环并通过 `node_write_document_draft` 直接写回草稿新版本。详见仓库根目录 `docs/modules/harness.md`。

## `membership-pay` 与 `payment-webhook`

先应用读者会员迁移。两个函数都需要 Supabase 提供的 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`，前者还需要 `SUPABASE_ANON_KEY`。支付参数仅写入 Edge Function Secrets，禁止放在前端环境变量中。按实际开通渠道配置，缺少配置的渠道返回 HTTP 503 和 `PAYMENT_NOT_CONFIGURED`，没有模拟支付入口。

| 渠道 | 必填 Secrets | 可选 Secrets |
| --- | --- | --- |
| 微信 Native v3 | `WECHAT_PAY_MCH_ID`、`WECHAT_PAY_APP_ID`、`WECHAT_PAY_API_V3_KEY`（32 字节）、`WECHAT_PAY_PRIVATE_KEY`（商户私钥）、`WECHAT_PAY_CERT_SERIAL`（商户证书序列号）、`WECHAT_PAY_PUBLIC_KEY`（微信支付公钥） | `WECHAT_PAY_PUBLIC_KEY_ID`（建议配置，校验回包与通知的 `Wechatpay-Serial`） |
| 支付宝当面付 | `ALIPAY_APP_ID`、`ALIPAY_SELLER_ID`、`ALIPAY_PRIVATE_KEY`（应用私钥）、`ALIPAY_PUBLIC_KEY`（支付宝公钥） | `ALIPAY_GATEWAY_URL`（默认正式网关 `https://openapi.alipay.com/gateway.do`） |

使用 RSA-2048，私钥为未加密 PKCS#8，公钥为 SPKI。支持 PEM、以 `\n` 表示换行的 PEM 或纯 Base64 DER。

- 读者先通过 `create_membership_order` 创建订单，再带用户 JWT 向 `/functions/v1/membership-pay` POST JSON，传入 `order_id`（订单 UUID）和 `action`（`create` 或 `sync`）。函数通过用户 RLS 读订单并校验归属。仅未过期的待付订单可生成 `qr_content`。查单允许补记迟到付款，已支付订单直接返回 `mode: "paid"`。
- 部署时保留 `membership-pay` 的 JWT 校验。仅 `payment-webhook` 关闭 JWT 校验。下单自动使用 `SUPABASE_URL` 下的 `/functions/v1/payment-webhook/wechat_pay` 或 `/functions/v1/payment-webhook/alipay` 作为通知地址，须确保平台可通过公网 HTTPS 访问。微信通知使用原文验签和 AES-GCM 解密，支付宝使用 RSA2 验签。两者都核对商户、应用与支付状态。
- 仅在平台签名和付款信息校验通过后使用 `service_role` 调用 `fulfill_membership_payment`。RPC 校验金额、渠道、交易号及幂等性。重复通知仍应答成功。遇到 `membership_fulfillment_failed` 日志，按渠道和订单号核查 `MB201`（状态冲突）、`MB202`（金额不符）、`MB203`（交易号冲突）或 `P0002`（找不到匹配订单）。处理失败不会向平台确认成功。
