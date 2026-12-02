# sense-site

星火工厂 · Signal to Story 面向读者的内容站（工程目录名 `sense-site`，用户可见品牌见 `src/config/brand.ts`）。

- 产品范围、权限与 0.5 方向：[docs/modules/site.md](../docs/modules/site.md)
- 部署与 SPA 回退：[docs/deployment.md](docs/deployment.md)

## 运行

```bash
npm install
npm run dev             # 配置 .env.local 后连接 Supabase（只用 URL + publishable key）
npm run typecheck && npm run lint && npm run test && npm run build
```

访问 `/preview` 可审核读者站的新页面：内容来自 `src/preview/data/site.json`，与正式站的数据源分离；开发环境和部署后的站点均可访问。页面和后台支持需求分别见 [页面规划](docs/site-redesign-plan.md) 与 [接口审核稿](docs/backend-interface-plan.md)。

构建前必须配置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`；缺少时构建失败。数据库出错时页面显示重试，不使用示例数据。

## 结构

```text
src/
├── app/               路由与 Provider
├── components/ui/     从 sense-console 复制的 shadcn（Base UI）组件
├── components/site/   站点自有组件：布局、卡片、阅读、状态
├── config/brand.ts    品牌文案唯一来源
├── contracts/site.ts  读者侧契约（与数据库公开列集合一致）
├── data/              页面测试使用的示例快照
├── features/          主题、React Query hooks
├── lib/               env、Supabase 客户端、markdown-it（html:false）
├── pages/             首页、探索、内容、404
├── services/          SiteService 接口及 Supabase / demo 两种实现；读者 Auth
└── test/              vitest；test/db 为 PGlite 权限隔离测试
```

数据库迁移不在本目录：站点读取 `content_documents` 的发布列，定义在仓库根目录 `supabase/migrations/20261126100000_publish_on_documents.sql`；权限测试为 `src/test/db/site-permissions.test.ts` 与 `supabase/tests/db/publish-document-db.test.ts`。

`src/test/db/` 使用 PGlite 在进程内应用 `supabase/migrations` 的全部迁移，并以 anon / 注册读者 / 后台成员身份真实执行 RLS 与 GRANT；不连接任何远程数据库。

## 组件与主题基线

`src/components/ui/{alert,badge,button,card,input,label,separator,sheet,skeleton}.tsx`、`src/lib/utils.ts`、`src/index.css` 的 token 部分、`components.json` 复制自 sense-console，基线提交 `db13ebf`。站点改动：sheet 关闭按钮文案改为中文；字体回退加入 Noto Sans SC；index.css 末尾追加站点阅读排版 `.site-prose`。依赖版本按 sense-console lockfile 的解析版本固定，markdown-it 与 PGlite 为本站新增。
