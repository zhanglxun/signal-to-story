# 2026-12-22 读者站采集批次复盘

## 如何定位

Supabase 的 `work_items.brief ->> 'sample_batch' = '2026-12-22'` 命中 37 条事项，创建时间为北京时间 14:00:20，覆盖 15 个分类。与提交 `aa9d492` 中的[预览数据](../../sense-site/src/preview/entries.json)可按 slug 对照。37 条事项中，查询时有 22 条已有发布快照，未发现与这批事项直接关联的 intake_events。不能据此断定当初走过哪种导入工具。

引用来自 `brief.site_meta.source_refs`，共 88 条，按 URL 精确去重后 71 条。以下为当时的记录，未重新验证网页或复测产品。来源日期有时是访问日或代码提交日。没有找到原始检索指令、候选池和淘汰记录，无法确认指定源白名单、检索词、时间窗或热度门槛。

## 可复用的选材方法（从样本归纳）

- 资讯先找发布方公告、作者原帖和版本说明。涉及争议时注明发言者、转述来源、时间和仍未确定的事实。
- 工程内容回查 README、版本、仓库 API、技能定义、许可证与官方文档。把读过文档、执行过命令、独立复现分开记录。
- 工具看功能、价格、许可和适用场景。案例保留业务问题、做法、结果，说明哪些数字只来自厂商。
- 视频与播客区分节目页、媒体可访问、抽帧、完整收看或收听。灵感作品记录创作者、方法和可借鉴之处。
- 提示词根据官方指南另写模板，标明实测状态。日报、周报、专题聚合多条来源。随笔样稿明确标识，不代替主理人经历。

## 下一轮建议

按栏目配置指定源、时间范围和目标条数。保留候选链接、发现途径、入选或淘汰理由、核验范围与未验证项。按规范化 URL 和同一事件去重，证据不足允许缺额。先产出待选清单，经编辑确认再进入稿件流程，发布保留人工门禁。

## 逐条来源与当时的核验备注

### 随笔（1？

- **（样稿）信息越多，越要先写下自己的判断**（2026-12-22）
  - 无外部引用
  - 无外部事实

### 灵感库（3）

- **《Dear Upstairs Neighbors》：动画师手绘驱动生成模型**（2026-01-26）
  - [Google 官方博客（2026-01-26）](https://blog.google/innovation-and-ai/models-and-research/google-deepmind/dear-upstairs-neighbors/) · [在 YouTube 观看](https://www.youtube.com/watch?v=eCk5VFKKz08)
  - 打开了 Google 官方博客；预告片经 oEmbed 确认为 Google DeepMind 频道；未观看全片。团队使用的定制模型并非公开产品。

- **Es Devlin《A National Portrait》：自拍汇成一幅流动的群像**（2026-05-14）
  - [Google 官方博客（2026-05-14）](https://blog.google/company-news/outreach-and-initiatives/arts-culture/es-devlins-a-national-portrait-for-the-national-portrait-gallery/) · [在 YouTube 观看](https://www.youtube.com/watch?v=a7dXBTHYaro)
  - 打开了 Google 官方博客；视频经 oEmbed 确认为 Google Arts & Culture；未亲自体验，展期已过。

- **一个人做的 AI 短片拿下 Runway 影展大奖**（2026-06-11）
  - [Runway AI Festival 放映厅（2026）](https://aif.runwayml.com/screening-room?year=2026) · [Envato：创作者访谈（2026-07-29）](https://elements.envato.com/learn/a-face-only-a-mother-could-love) · [影展报道：Let's Data Science](https://letsdatascience.com/news/runway-showcases-ai-generated-shorts-to-packed-audience-3825c8ad) · [在 YouTube 观看](https://www.youtube.com/watch?v=ZkEi1KU6DtQ)
  - 打开了影展放映厅、Envato 访谈和一篇报道；YouTube 链接经 oEmbed 确认为 Runway 官方频道；未观看全片；制作时长存在分歧。

### AI 周报（1）

- **AI 周报 2026 第 51 周：实时交互、分级开放与研发把关**（2026-12-20）
  - [Gemini Helium](https://deepmind.google/blog/introducing-gemini-helium/) · [GPT-Live-1.2](https://openai.com/index/introducing-gpt-live-1-2) · [Meet Skydive](https://openai.com/index/meet-skydive) · [Gemini Titanium](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-titanium-frontier-cyber-defense/) · [Claude Conjectures](https://www.anthropic.com/conjectures) · [OpenAI 人类监督研究](https://openai.com/index/human-oversight-of-ai-research) · [Anthropic AI 研究安全措施](https://www.anthropic.com/news/expanding-safeguards-ai-research)
  - 7 个来源页面均打开过；Skydive 倍速等为厂商说法。

### AI 日报（1）

- **AI 日报 12-22：Opus 5.6 与 GPT-Ada 同日亮相**（2026-12-22）
  - [Anthropic 发布 Opus 5.6 与 Sonnet 5.6](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) · [OpenAI Voyager 与 GPT-Ada](https://openai.com/index/voyager) · [预训练研究拦截引发争议](https://x.com/Sam_McCandlish/status/2134118897267728668) · [GPT-6.2 Cyber](https://openai.com/index/introducing-gpt-6-2-cyber) · [Anthropic 的“限速”试点](https://x.com/AnthropicAI/status/2135163825662177436) · [Claude Code 2.1.354](https://github.com/anthropics/claude-code/releases/tag/v2.1.354) · [纳德拉谈网络安全](https://x.com/satyanadella/status/2134674194805731805) · [Antigravity 上手机](https://antigravity.google/blog/antigravity-mobile)
  - 由当日 8 条单篇汇总，来源核对情况见各条。

### AI 解读（6）

- **Anthropic 发布 Claude Opus 5.6 与 Sonnet 5.6，价格不变**（2026-12-21）
  - [Anthropic：Claude Opus 5.6 与 Sonnet 5.6 发布公告](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) · [Artificial Analysis 在 X 上的评测帖](https://x.com/ArtificialAnlys/status/2135099265554997386)
  - 打开过 Anthropic 公告与 X 帖；未阅读系统卡，跑分未独立复现。

- **Anthropic 拦截大模型预训练研究，X 上争议升温**（2026-12-19）
  - [@Sam_McCandlish 的 X 帖](https://x.com/Sam_McCandlish/status/2134118897267728668) · [Anthropic：Expanding our safeguards on AI research](https://www.anthropic.com/news/expanding-safeguards-ai-research) · [SiliconANGLE：发布与争议报道](https://siliconangle.com/2026/12/21/anthropic-ships-claude-opus-5-6-and-sonnet-5-6-amid-backlash-over-its-pretraining-block/)
  - 打开过 McCandlish 帖、Anthropic 公告、SiliconANGLE；Delangue 原回复帖未单独抓取，引语转自 SiliconANGLE。

- **Anthropic 试行 AI 自我改进“限速”：新模型 14 天内不做能力研究**（2026-12-21）
  - [@AnthropicAI 的 X 帖](https://x.com/AnthropicAI/status/2135163825662177436) · [Anthropic：Piloting a speed limit on AI self-improvement](https://www.anthropic.com/news/piloting-a-speed-limit)
  - 打开过 X 帖与 Anthropic 原文。

- **GPT-6.2 Cyber 亮相：OpenAI 向审核过的防守方开放更强安全能力**（2026-12-21）
  - [OpenAI：Introducing GPT-6.2 Cyber](https://openai.com/index/introducing-gpt-6-2-cyber)
  - 打开过 OpenAI 公告；对比数据以该页为准；未读系统卡。

- **OpenAI 推出 Voyager 计划，首个模型 GPT-Ada 仅向合作方开放**（2026-12-21）
  - [OpenAI：Introducing OpenAI Voyager](https://openai.com/index/voyager) · [@OpenAI 的 X 发布帖](https://x.com/OpenAI/status/2135014448427565210) · [OpenAI：GPT-Ada 与物理学研究](https://openai.com/index/gpt-ada-physics)
  - 打开过 Voyager 页、物理学文章与 @OpenAI 帖；未读系统卡和预印本。

- **纳德拉 X 长文：AI 时代弄坏东西的速度正超过修复速度**（2026-12-20）
  - [@satyanadella 的 X 长文](https://x.com/satyanadella/status/2134674194805731805)
  - 通过 fxtwitter 读取了长文全文。

### 开源项目（3）

- **browser-use 1.0.12：让模型写 Python 操作真实浏览器**（2026-12-08）
  - [browser-use/browser-use 仓库与 README](https://github.com/browser-use/browser-use) · [browser-use/browser-use 1.0.12 发布说明](https://github.com/browser-use/browser-use/releases/tag/1.0.12) · [GitHub API: browser-use/browser-use](https://api.github.com/repos/browser-use/browser-use)
  - 打开了 README、releases/latest 和仓库 API；命令未执行；未采用厂商的基准成绩。

- **MarkItDown：把 Office、PDF 等文件转成给模型读的 Markdown**（2026-12-03）
  - [microsoft/markitdown 仓库与 README](https://github.com/microsoft/markitdown) · [microsoft/markitdown v0.1.10 发布说明](https://github.com/microsoft/markitdown/releases/tag/v0.1.10) · [GitHub API: microsoft/markitdown](https://api.github.com/repos/microsoft/markitdown)
  - 打开了 README、releases/latest 和仓库 API；命令未执行。

- **OpenCode v2.6.6：终端与桌面端的开源编程代理**（2026-12-20）
  - [anomalyco/opencode 仓库与 README](https://github.com/anomalyco/opencode) · [anomalyco/opencode v2.6.6 发布说明](https://github.com/anomalyco/opencode/releases/tag/v2.6.6) · [GitHub API: anomalyco/opencode](https://api.github.com/repos/anomalyco/opencode)
  - 打开了 README、releases/latest 和仓库 API；模型接入与定价未核实；命令未执行。

### AI 编程（3）

- **Claude Code 2.1.354：默认切到 5.6 系列，升级前看几处变化**（2026-12-21）
  - [Claude Code v2.1.354 发布说明](https://github.com/anthropics/claude-code/releases/tag/v2.1.354) · [@ClaudeDevs 关于 prompt-audit 的 X 帖](https://x.com/ClaudeDevs/status/2135116572239057194) · [@ClaudeDevs 关于节日用量的 X 帖](https://x.com/ClaudeDevs/status/2135099285721289000)
  - 打开过 GitHub 发布说明与两条 X 帖；未本地安装验证。

- **用 Claude Code 写代码：先给它一个能判定通过与否的检查**（2026-12-22）
  - [Claude Code 文档：Best practices](https://code.claude.com/docs/en/best-practices)
  - 打开了 best-practices 页面的 Markdown 版；页面无发布日期，source_date 为访问日期；示例未执行。

- **规格驱动开发实操：Spec Kit 的短流程与完整流程**（2026-12-15）
  - [Spec Kit Quickstart](https://github.github.com/spec-kit/quickstart.html) · [github/spec-kit v1.5.1 发布](https://github.com/github/spec-kit/releases/tag/v1.5.1) · [github/spec-kit 仓库](https://github.com/github/spec-kit)
  - 打开了 Quickstart、README、releases/latest 与仓库 API；命令未执行。

### AI 工具（4）

- **Descript：像改文档一样剪视频和播客**（2026-12-22）
  - [Descript 官网](https://www.descript.com/) · [Descript 定价页](https://www.descript.com/pricing)
  - 打开了官网首页和定价页；功能未实测；剪映仅作为替代方向提及，未核对其现行功能。

- **ElevenLabs：配音、声音克隆与多语言音频**（2026-12-22）
  - [ElevenLabs 官网](https://elevenlabs.io/) · [ElevenLabs 定价页](https://elevenlabs.io/pricing)
  - 打开了官网和定价页；语音效果未实测；中文效果提醒是一般性建议。

- **Google Antigravity 推出 Android 与 iOS 原生应用**（2026-12-21）
  - [Google Antigravity 官方博客](https://antigravity.google/blog/antigravity-mobile) · [@Google 的 X 帖](https://x.com/Google/status/2135111451014565979)
  - 打开过官方博客与 @Google 帖；未安装应用。

- **n8n：可逐步查看的 AI 工作流自动化，支持自托管**（2026-12-22）
  - [n8n 官网](https://n8n.io/) · [n8n 定价页](https://n8n.io/pricing/) · [n8n 许可证](https://github.com/n8n-io/n8n/blob/master/LICENSE.md)
  - 打开了官网、定价页和许可证原文，星标来自 GitHub API；未实测；Zapier、Make 仅作替代提及。

### 播客（2）

- **Latent Space：LangChain 两位嘉宾谈 Agent 工程现状**（2026-12-17）
  - [节目页面](https://latent.space/p/langchain-agents) · [Latent Space RSS](https://api.substack.com/feed/podcast/1084089.rss)
  - 读取了 RSS 条目与节目页；音频带 Referer 返回 206 audio/mpeg；未收听音频。

- **Lex Fridman #507：Claude Code 负责人谈 AI Agent 与编程的未来**（2026-12-20）
  - [节目页面](https://lexfridman.com/boris-cherny-katelyn-lesse/) · [Lex Fridman Podcast RSS](https://lexfridman.com/feed/podcast/)
  - 读取了 RSS 条目与节目页；音频带 Referer 返回 206 audio/mpeg；未收听音频，未读逐字稿。

### 视频（2）

- **Meta 发布 Muse Video 2：在聊天里用一句话生成带声音的视频**（2026-12-16）
  - [Tell Your Story With New Muse Image and Video Features（Meta）](https://about.fb.com/news/2026/12/introducing-muse-image-2-muse-video-2-new-ai-features/)
  - 打开了 Meta 发布文章；mp4 带 Referer 返回 206 video/mp4，抽帧查看过；文章页标注日期 2026-12-16；能力为厂商声明。

- **官方演示：Claude Opus 5.6 只用鼠标键盘在 Blender 里搭金门大桥**（2026-12-21）
  - [Introducing Claude Opus 5.6 and Claude Sonnet 5.6（Anthropic）](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6) · [@claudeai 发布帖（X）](https://x.com/claudeai/status/2135097185549070631)
  - 打开了 Anthropic 发布页和 fxtwitter 帖子；mp4 带 Referer 返回 206 video/mp4，抽帧查看过内容；效果为厂商演示，未独立复现。

### Skills（3）

- **Skill：frontend-design，让代理做出不像模板的界面**（2026-09-03）
  - [frontend-design SKILL.md](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) · [frontend-design 许可证](https://github.com/anthropics/skills/blob/main/skills/frontend-design/LICENSE.txt) · [anthropics/skills README](https://github.com/anthropics/skills)
  - 打开了 SKILL.md、LICENSE.txt 开头、README 与 marketplace.json；source_date 为该目录最近一次提交日期；未安装或运行。

- **Skill：mcp-builder，按四个阶段开发 MCP 服务器**（2026-10-28）
  - [mcp-builder SKILL.md](https://github.com/anthropics/skills/blob/main/skills/mcp-builder/SKILL.md) · [mcp-builder 许可证](https://github.com/anthropics/skills/blob/main/skills/mcp-builder/LICENSE.txt) · [anthropics/skills README](https://github.com/anthropics/skills)
  - 打开了 SKILL.md、LICENSE.txt 开头、README 与 marketplace.json；source_date 为该目录最近一次提交日期；未安装或运行。

- **Skill：webapp-testing，用 Playwright 测试本地网页应用**（2026-04-20）
  - [webapp-testing SKILL.md](https://github.com/anthropics/skills/blob/main/skills/webapp-testing/SKILL.md) · [webapp-testing 许可证](https://github.com/anthropics/skills/blob/main/skills/webapp-testing/LICENSE.txt) · [anthropics/skills README](https://github.com/anthropics/skills)
  - 打开了 SKILL.md、LICENSE.txt 开头、README 与 marketplace.json；source_date 为该目录最近一次提交日期；未安装或运行。

### 专题（1）

- **专题：最强的 AI，正在变成分级供应**（2026-12-22）
  - [OpenAI：Voyager](https://openai.com/index/voyager) · [OpenAI：GPT-6.2 Cyber](https://openai.com/index/introducing-gpt-6-2-cyber) · [Anthropic：扩大对 AI 研究用途的限制](https://www.anthropic.com/news/expanding-safeguards-ai-research) · [Anthropic：Opus 5.6 与 Sonnet 5.6](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6)
  - 由本批已核对的单篇汇编，未新增事实

### 提示词（3）

- **中文知识长图提示词：一个主题讲清三个要点**（2026-12-22）
  - [OpenAI：Prompt GPT Image for reliable results](https://developers.openai.com/api/docs/guides/image-prompting)
  - 打开了 OpenAI 图像提示指南原文；模板为原创，未生成或测试图片。

- **小店商品场景图提示词：换场景，不改商品**（2026-12-22）
  - [Google：Gemini API 图像生成与提示指南](https://ai.google.dev/gemini-api/docs/image-generation) · [OpenAI：Prompt GPT Image for reliable results](https://developers.openai.com/api/docs/guides/image-prompting)
  - 打开了 Google 与 OpenAI 两份官方指南原文；模板为原创，未生成或测试图片。

- **把零散笔记写成初稿的提示词：先列证据，再动笔**（2026-12-22）
  - [Anthropic：Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
  - 打开了 Anthropic 提示指南；模板为原创，未实际运行。

### 案例库（2）

- **五人货运合规团队用 Claude 重建系统，称报税差错率从 7% 降到零**（2026-09-10）
  - [What 1,000 small business owners taught us about AI（Anthropic，2026-09-10）](https://claude.com/resources/articles/what-1-000-small-business-owners-taught-us-about-ai)
  - 打开了两篇 Anthropic 文章原文；公司身份对应关系为推断；数字未独立核实。

- **婴儿车零售商用 Claude 做扫码收藏清单，找回离店顾客线索**（2026-09-15）
  - [Claude for Small Business launches new workflows, integrations, and training programs（Anthropic，2026-09-15）](https://claude.com/blog/claude-for-small-business-launches-new-workflows-integrations-and-training-programs)
  - 打开了 Anthropic 9 月 15 日文章原文；未找到零售商自己的说明，数字与做法细节均未独立核实。

### 教程课程（2）

- **教程：用 Claude Code Hooks 自动格式化并保护敏感文件**（2026-12-22）
  - [Claude Code 文档：Automate actions with hooks](https://code.claude.com/docs/en/hooks-guide)
  - 打开了 hooks-guide 页面的 Markdown 版；页面无发布日期；合并后的 JSON 由本站拼接，全部未执行。

- **教程：用 codex exec 把 Codex 接进脚本和流水线**（2026-12-22）
  - [OpenAI 文档：Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
  - 打开了 learn.chatgpt.com 的 Markdown 版文档；页面无发布日期；命令未执行。
