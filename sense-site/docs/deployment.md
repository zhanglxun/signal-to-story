# sense-site 部署说明

Cloudflare Workers 构建与部署配置如下。

## 构建

```bash
npm ci && npm run build   # 产物：dist/
```

构建期环境变量（只允许浏览器安全值）：

| 变量 | 说明 |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable key；禁止 service_role / secret key |
| `VITE_SITE_NAME` / `VITE_SITE_DESCRIPTION` | 站点标题与简介（可选） |
| `VITE_SITE_ORGANIZATION_ID` | 可选：只显示该组织已发布的稿件 |

前两项必须作为构建环境变量提供，否则构建会失败。Vite 将它们写入浏览器代码，因此只能使用公开的 publishable key。

Cloudflare Workers 构建设置：根目录 `sense-site`，构建命令 `npm ci && npm run build`，部署命令 `npx wrangler deploy`，预览命令 `npx wrangler preview`。仓库中的 `wrangler.jsonc` 指向 `dist/` 并配置 SPA 回退。

## SPA 回退

所有未命中静态文件的路径都要返回 `index.html`（HTTP 200），否则直接打开 `/content/:slug` 会 404。

- Cloudflare Workers：使用 `wrangler.jsonc` 中的 `single-page-application`。
- Netlify：需要单独配置 SPA 重写规则。
- Nginx：`location / { try_files $uri /index.html; }`
- Vercel：`{"rewrites":[{"source":"/(.*)","destination":"/index.html"}]}`

## 数据权限

- 站点不需要读者登录：只用 publishable key 以 `anon` 读取 `content_documents` 的发布列，RLS 只放行已发布（`published_at` 非空）的行。
- 上线 / 下线由控制台的发布操作决定（`publish_document` / `unpublish_document`）。

## 缓存

只对静态资源做长缓存；不要在 CDN 层长时间缓存 Data API 响应（下线需要立即生效）。
