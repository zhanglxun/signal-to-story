# 文档入口

> 0.5.0 起所有文档只放在本目录。旧的 `docs-site/`、`sense-console/docs/` 已精简合并到这里后删除，原文可在 `codex/0.3` 分支的历史中查到。

| 文档 | 用途 | 什么时候读 |
| --- | --- | --- |
| [architecture.md](architecture.md) | 分层、目录、模块调用关系、调整顺序 | 动任何结构之前 |
| [product.md](product.md) | 产品定位、内容方法论、质量门禁 | 做内容相关功能、写 Agent 提示词或评估清单时 |
| [database.md](database.md) | 数据库目标模型、表归属、迁移步骤 DB0～DB7 | 动表结构或迁移之前 |
| [status.md](status.md) | 已实现什么、怎么本地验证、已知断层 | 判断某个能力能不能用时 |
| [research.md](research.md) | 外部 Agent 工程研究的结论 | 设计 Agent 循环和门禁时 |
| [ACP-info.md](ACP-info.md) | ACP 协议规范、多 CLI 接入矩阵与本地驱动安全边界 | 接入或改造本地 Agent CLI / ACP 时 |
| [modules/](modules/) | 每个模块一页：职责、现状、0.5 调整方向 | 改某个模块时 |
| [tasks/](tasks/) | 进行中的迭代与专项任务（完成后删除，结论进模块文档） | 认领或安排下一项工作时 |
| [conventions/frontend.md](conventions/frontend.md) | 前端组件与 shadcn 约定 | 写前端时 |

模块文档：

- [data-model.md](modules/data-model.md)：组织与权限基座、资产、对象存储、Supabase 安全清单
- [harness.md](modules/harness.md)：Agent 任务队列、循环、Mandate 门禁
- [chat.md](modules/chat.md)：标准 Chat Agent 入口、Runtime & Model Catalog 与 Pi 内核设计
- [intake.md](modules/intake.md)：外部收录网关、Web 速记、飞书/企微
- [content.md](modules/content.md)：稿件、版本、审核、发布与复盘
- [video.md](modules/video.md)：视频工坊与视频 worker
- [site.md](modules/site.md)：读者站 sense-site

专项任务：

- [console-to-site-alignment.md](tasks/console-to-site-alignment.md)：后台分类、菜单与读者站栏目的对应关系，三段流程，以及工作包 T1～T5（T1 本地已完成）
- [site-data-plan.md](tasks/site-data-plan.md)：读者站接入发布快照、配置字典、数据质检与后台任务拆分（D1 已迁移，待人工发布验收）
- [site-navigation.md](tasks/site-navigation.md)：读者站各栏目设计重点与权益的评审记录（菜单已定稿，见 [读者站 README](../sense-site/README.md)）
- [site-auth-and-membership.md](tasks/site-auth-and-membership.md)：读者站 6 位邮箱验证码登录、统一订单/激活码/权益模型、后台读者与会员三页及微信/支付宝 Edge Functions（Tracks A～D 本地已实现并验证，待远端 step8 与 Auth 配置上线）
- [iteration-1.md](tasks/iteration-1.md)：**当前迭代**（0.5.0 之后的打磨与优化，含部署与启停命令）
- [read-to-publish.md](tasks/read-to-publish.md)：1.0.0 第一件事，读 → 想 → 写 → 发主线（不加表，以事项为主线）
- [draft-evidence-plan.md](tasks/draft-evidence-plan.md)：AI 出稿信源准备与事实评估改造（1a 已完成，1b 与第二阶段待评审）
- [portrait-studio.md](tasks/portrait-studio.md)：影像 · 人物写真工坊（Phase 1 后台闭环，0 新表 DB-D19：复用 `membership_orders`/`prompt_examples`/`assets`/七牛云 + 本机 `gemini`/`codex` CLI；实施中）

## 维护规则

1. **一个主题只写一处**。别处只放链接，不复制内容。
2. **事实、建议、决定分开标记**。「已有」指代码已经存在，不代表已经上线或验证过。
3. **代码旁边的 README 只写怎么运行**（例如 `workers/agent/README.md`），设计内容写在这里。
4. **完成的计划不保留**。结论写进模块文档，过程文档删掉，需要时去 git 历史里找。
5. 文档里不写密钥、线上项目 ID 和个人路径。
