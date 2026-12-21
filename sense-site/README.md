# sense-site

星火工厂 · Signal to Story 面向读者的内容站（工程目录名 `sense-site`，用户可见品牌见 `src/config/brand.ts`）。

- 产品范围、权限与 0.5 方向：[docs/modules/site.md](../docs/modules/site.md)
- 部署与 SPA 回退：[docs/deployment.md](docs/deployment.md)

## 运行

```bash
npm install
npm run dev             # 本地离线 JSON 原型，无需 .env.local
npm run typecheck && npm run lint && npm run test && npm run build
```

当前默认入口为离线评审版，开发和构建均不连接 Supabase。修改 [site.json](src/reader/site.json) 调整栏目和内容，媒体放在 public/art。收藏和课程保存在本机浏览器。问答、会员、订阅和联系表单只做演示。原联网路由保留在 src/app/published-routes.tsx，仅供旧版回归测试。请勿将离线版当作正式内容站部署。

## 结构

```text
src/
├── app/               路由与 Provider
├── components/ui/     从 sense-console 复制的 shadcn（Base UI）组件
├── components/site/   站点自有组件：布局、卡片、阅读、状态
├── config/brand.ts    品牌文案唯一来源
├── contracts/site.ts  读者侧契约（与数据库公开列集合一致）
├── features/          主题、React Query hooks
├── lib/               env、Supabase 客户端、markdown-it（html:false）
├── reader/            离线评审版页面、样式和内容数据
├── pages/             首页、全部内容、内容详情、关于、404
├── services/          SiteService 接口及 Supabase 实现
└── test/              vitest；test/db 为 PGlite 权限隔离测试
```

数据库迁移不在本目录：旧版站点读取 `content_documents` 的发布列，定义在仓库根目录 `supabase/migrations/20261126100000_publish_on_documents.sql`；权限测试为 `src/test/db/site-permissions.test.ts` 与 `supabase/tests/db/publish-document-db.test.ts`。

`src/test/db/` 使用 PGlite 在进程内应用 `supabase/migrations` 的全部迁移，并以 anon / 注册读者 / 后台成员身份真实执行 RLS 与 GRANT；不连接任何远程数据库。

## 组件与主题基线

`src/components/ui/{alert,badge,button,card,input,label,separator,sheet,skeleton}.tsx`、`src/lib/utils.ts`、`src/index.css` 的 token 部分、`components.json` 复制自 sense-console，基线提交 `db13ebf`。站点改动：sheet 关闭按钮文案改为中文；字体回退加入 Noto Sans SC；index.css 末尾追加站点阅读排版 `.site-prose`。依赖版本按 sense-console lockfile 的解析版本固定，markdown-it 与 PGlite 为本站新增。
