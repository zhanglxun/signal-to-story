# sense-site

星火工厂 · Signal to Story 面向读者的内容站（工程目录名 `sense-site`，用户可见品牌见 `src/config/brand.ts`）。

- 产品范围、权限与 0.5 方向：[docs/modules/site.md](../docs/modules/site.md)
- 部署与 SPA 回退：[docs/deployment.md](docs/deployment.md)

## 菜单结构（2026-12-22 定稿）

**这里是读者站菜单的唯一说明**，其他文档只引用，不另列一份。离线与真实模式使用同一份菜单。

| 分组 | 菜单项（括号内为发布编码） |
| --- | --- |
| 置顶 | 今天，右侧小字显示当前日期与星期 |
| 发现 | AI 日报 `daily`、AI 解读 `analysis`、AI 周报 `weekly`、专题 `topic` |
| 开发与实践 | AI 编程 `coding`、开源项目 `open-source`、教程课程 `tutorial`、案例库 `case` |
| 工具与创意 | AI 工具 `tool`、提示词 `prompt`、Skills `workflow`、灵感库 `inspiration` |
| 视听主理人 | 视频 `video`、播客 `podcast`、随笔 `essay` |
| 我的 | 我的书架、问星火、会员中心 |
| 了解合作 | 关于我们、联系合作 |

- **内容栏目**：名称、分组、顺序和是否启用由 [site-channels.json](src/config/site-channels.json) 决定，与后台副本必须一致（根测试校验）。**服务入口**由 [groups.json](src/reader/groups.json) 决定。
- **AI 速递 `flash` 已停用**：不进菜单，后台不能新选。编码保留，已发布的旧稿仍可打开。
- **Skills 沿用 `workflow` 编码**：只改显示名，不需要数据库迁移。原「工作流」内容归入 Skills 或教程课程。
- **教程与课程合并**为「教程课程」，不再有单独的「课程」和「我的课程」。
- **顶栏**固定在页面顶部：左侧为当前位置，右侧为更新日志、明暗切换；离线演示另有会员和订阅。
- **左下角账号区**：未登录显示「登录 / 免费注册」；登录后显示头像、昵称和身份，点开为个人中心、继续阅读、订阅设置、退出登录。离线演示可点击切换两种状态。
- **尚未实现的功能**：真实模式已提供 Supabase 邮箱验证码登录与读者建档（`/account`，与公开 `anon` 内容读取客户端隔离）、会员状态与订单记录、激活码核销，以及支付宝/微信下单与状态轮询（`/browse/会员中心`；`membership-pay` 函数未配置商户时显示占位收款码并提示请勿付款）。会员档位、价格与权益列表按数据库 `membership_plans` 的启用套餐动态渲染（权益对比表读各套餐的 `entitlements`），读取失败时只展示参考价格、不可下单；离线演示的默认三档在 [membership.ts](src/config/membership.ts)。会员专属内容尚未提供；背景见 [docs/tasks/site-auth-and-membership.md](../docs/tasks/site-auth-and-membership.md)。菜单里的「问星火」（跨文章问答）仍显示「筹备中」说明，不放演示数据；文章页右下角的「问星火」已可就单篇提问，只对后台 owner / 管理员开放，需要 Agent 节点在线。
- 「关于我们」「联系合作」「更新日志」的文字在 [pages.json](src/config/pages.json)。

## 运行

```bash
npm install
npm run dev             # 默认：读数据库中已发布的内容，需要 .env.live.local
npm run dev:demo        # 离线样例，不连数据库
npm run typecheck && npm run lint && npm run test
```

`npm run dev` 与 `npm run dev:live` 相同。启动后终端 `VITE` 版本号旁会显示当前模式（`live` / `demo` / `preview`），页面按模式选择数据源的代码在 [routes.tsx](src/app/routes.tsx)。菜单调整见上一节，离线样例内容在 [site.json](src/reader/site.json)。离线问答、会员、订阅和联系表单只做演示，不能上线。

## 真实发布数据

在本目录的 .env.live.local 中按 [.env.example](.env.example) 提供 VITE_SUPABASE_URL、VITE_SUPABASE_PUBLISHABLE_KEY、VITE_SITE_ORGANIZATION_ID。仅使用公开客户端密钥。

```bash
npm run dev -- --host 127.0.0.1 --port 5197
npm run build        # 上线用：真实数据，缺少任一配置就失败
npm run deploy       # 构建并手动上传到 Cloudflare（首次先执行 npx wrangler login）
```

**「今天」按发布时间倒序**：最新发布的一篇作头条，其余按「今日更新 / 昨天 / 日期」分组；日报和专题放在侧栏，不影响主列表顺序。首页配置里指定了头条时以配置为准。live 模式切回标签页时会自动刷新。

**预览真实样稿**：`npm run dev:preview -- --host 127.0.0.1 --port 5194` 使用真实模式的界面，数据来自 [entries.json](src/preview/entries.json)（与已发布行同结构，2026-12-22 收集，尚未人工审核）。它不进入离线和 live 构建。

`npm run build` 写入 dist，只用于真实站点；演示版用 `npm run build:demo`，写入 dist-demo，禁止上线。live 通过匿名 Data API 读取指定组织的已发布快照，缺少配置或查询失败时显示错误，不混用样例。支持 15 个启用栏目、标签筛选、日报和专题。首页配置见[站点模块](../docs/modules/site.md)，搜索仅匹配标题和摘要。书架是浏览器本地收藏，按组织与演示数据隔离。旧版路由仅供回归测试。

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
