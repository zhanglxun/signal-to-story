# 星火工厂 · Signal to Story

面向个人内容生产与 AI 协作的 **Content Ops 控制系统**：把信息、选题、稿件、视频、审核、发布和复盘组织成可查询、可审核、可追溯的生产流程。Agent 产出提案，人负责判断和放行。

产品中文名「星火工厂」，英文名「Signal to Story」。`sense-console`、`sense-site` 只是工程目录名。企业及版权标识暂用 `susesne.cn`。线上控制台：https://story.susense.cn/ （目前只部署了 V1）。

## 当前版本：0.5.0（已合并进 `main`）

0.5.0 按职责重整了目录结构，并让 Chat 在生产可用；当前在做迭代 1「打磨与优化」（[docs/tasks/iteration-1.md](docs/tasks/iteration-1.md)）。**先读 [docs/architecture.md](docs/architecture.md)**：分层、目标目录、模块调用关系和调整顺序（R0～R5）都在里面。所有文档的入口是 [docs/README.md](docs/README.md)。

## 本地启动后台和读者站

在 UI 中将工作目录设为**项目根目录**，每条命令单独保存为一个启动项。三个服务可以同时运行。看样例只需启动 Demo，验证真实发布时启动后台和 Live。

### 1. 管理后台 · [打开 5198](http://127.0.0.1:5198/)

```bash
npm --prefix sense-console run dev -- --host 127.0.0.1 --port 5198 --strictPort
```

登录后连接真实 Supabase 项目。编辑、审批和发布操作会写入真实数据库。

### 2. 读者站 Demo · [打开 5196](http://127.0.0.1:5196/)

```bash
npm --prefix sense-site run dev -- --host 127.0.0.1 --port 5196 --strictPort
```

使用本地 JSON 样例，无需配置数据库。适合预览完整栏目和页面效果。

### 3. 读者站 Live · [打开 5197](http://127.0.0.1:5197/)

```bash
npm --prefix sense-site run dev:live -- --host 127.0.0.1 --port 5197 --strictPort
```

只读取指定组织已发布的内容。后台审核通过后还需正式发布，刷新此页面才能看到新版。

### 首次配置与停止

- 如未安装依赖，在根目录分别执行 `npm --prefix sense-console install` 和 `npm --prefix sense-site install`。
- 后台按 [后台配置示例](sense-console/.env.example) 填写 `sense-console/.env.local` 中的 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。
- Live 按 [读者站配置示例](sense-site/.env.example) 填写 `sense-site/.env.live.local`，使用与后台相同的项目地址、公开密钥，并设置 `VITE_SITE_ORGANIZATION_ID`。修改配置后重启对应服务。
- 在 UI 中停止对应任务，或在终端按 `Ctrl+C`。若提示端口被占用，先检查对应服务是否已经启动。以上命令固定端口，不会自动切换地址。

## 核心原则

1. Console 只做控制和展示，不跑长任务；长任务由出站 worker 从数据库认领执行。
2. 普通读写由浏览器经 Supabase RLS / RPC 直连，不建传统后端 API。
3. Postgres 管状态、队列和关系；媒体二进制放对象存储。
4. Agent 只出提案；批准、发布、付费渲染由人放行，并由数据库触发器和 RPC 强制执行。
5. 外部内容一律当作数据，不能当作指令；`service_role` 和各类密钥绝不进浏览器。
6. 先跑通一条真实链路，再加抽象和自动化。

## 目录

```text
signal-to-story/
├── docs/              文档（唯一入口）
├── knowledge-base/    写作 SOP 与品牌规范，worker 直接读取（无数据库表）
├── supabase/          迁移、RLS、RPC、Edge Functions（_shared/ 放函数共享代码）、数据库测试
├── workers/           长任务进程：agent/（Node，本机节点）、video/（Python，engine/ 为视频引擎）
├── testing/           共享测试基建（PGlite harness 等）
├── sense-console/     控制台前端（只是 Web）
├── sense-site/        读者站
└── package.json       运行时一侧（workers、数据库测试、testing）的依赖与命令
```

## 本地验证

```bash
npm install && npm run typecheck && npm run lint && npm test   # 运行时：workers + 数据库（PGlite）
npm run test:video-worker                                       # Python 视频 worker
npm run demo:harness                                            # 出稿循环，使用假模型
npm --prefix sense-console run typecheck && npm --prefix sense-console run lint
npm --prefix sense-console run test && npm --prefix sense-console run build
npm --prefix sense-site run typecheck && npm --prefix sense-site run lint
npm --prefix sense-site run test && npm --prefix sense-site run build
```

完整的命令、实现状态和已知断层见 [docs/status.md](docs/status.md)。
