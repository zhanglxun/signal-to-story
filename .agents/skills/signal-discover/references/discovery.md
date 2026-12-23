# 发现入口与 FxTwitter 工作流

每轮用相同的截止时刻 T，先做低成本检索和去重，再展开帖子及查阅文件。以下是可替换的起始源，不是历史白名单。每类至少尝试英文、中文各一条检索，注明未覆盖范围。

## 1. 先查 X

### 从重点账号查首发

有指定名单先用指定名单。没有时按主题挑 3～6 个候选账号。各栏按[作者选择](x-authors.md)轮查。开源项目和 Skills 可从 @OpenAIDevs、@ClaudeDevs、@GitHub、@vercel、@huggingface、@Alibaba_Qwen、@deepseek_ai 起步。先由机构官网或已确认的仓库反查账号，未核实归属的账号只作发现线索。再追溯项目维护者、贡献者和实际使用者，区分首发、使用反馈、复读推广。

读取公开内容时优先尝试 [FxTwitter v2](https://docs.fxembed.com/api/twitter/)，基址为 `https://api.fxtwitter.com`。仅使用可用的只读 HTTP 工具，不发送登录凭据、Cookie 或内部数据。默认串行，所有栏目合计每批最多 30 次 FxTwitter 请求，包含补查和重试。达到上限列出未查部分。

1. **时间线**。对去掉 @ 的账号请求 `GET /2/profile/{handle}/statuses?count=20&since={unix_seconds}`。首次按目标窗口读取，默认 48 小时，AI 编程为 72 小时。工具、教程、案例、灵感、提示词、视频和播客的 X 发现最多回看 7 天，较长窗口由目录、发布记录和原站检索补充。同账号多栏取最长的 X 窗口后按栏目过滤。增量时从对应账号和栏目上次完整成功截止前 2 小时开始，首次覆盖新栏目或上轮截断时按完整窗口读取，按 ID 去重。按实际发帖时间过滤置顶和过期帖。首屏 204 表示该页未见晚于 since 的内容，不解析空正文。200 时检查 JSON 的 `code` 和 `results`。需续页时传 URL 编码后的 `cursor.bottom` 作为 `cursor`，不再传 since。每账号最多 2 页，游标重复、到达窗口或无下一页即停。截断须标注。
2. **筛帖**。视频和播客按[视听来源](video-podcast.md)找完整演示、节目单集、嘉宾及勘误，短剪回查长版。灵感和提示词按[原作与模板检索](inspiration-prompts.md)找作者及公开流程。可用 [FxTwitter 媒体列表](https://docs.fxembed.com/api/twitter/operations/2profilehandlemedia/) `GET /2/profile/{handle}/media?count=20` 替代一页发现请求，按时间过滤并共用请求上限。回到作者正文和无图回复核对署名、参数、更正与授权。不可凭媒体地址判断作者或许可。解读和编程使用[专属检索式和热帖规则](analysis-coding.md)，保留无仓库链接的调价、观点、故障或纠错帖。工具、教程和案例按[栏目规则](tools-tutorials-cases.md)查具体用法、作业、使用结果及失败材料。开源项目和 Skills 优先含仓库、发布页、技能目录链接，或说明项目名、任务和演示的作者帖。关注 `open sourced`、`we built`、`released`、`SKILL.md`、开源、首发、实测、避坑。排除纯转发、抽奖、求 Star 和无具体对象的榜单。缺链接时检查同作者串帖。
3. **补全证据**。从 X 或 Twitter 的 `/status/{id}` 取数字字符串。已有完整时间线正文就复用，否则查 `GET /2/status/{id}` 的 `status`。上下文缺失时查 `GET /2/thread/{id}`，逐条区分发帖人、引用者和第三方。核对作者、原文、时间、展开链接和媒体说明。互动量带观测时刻，缺值不补零。保留原始 X 地址，另记读取途径 FxTwitter。原文没读全时说明范围。
4. **回查原始出处**。解读和编程先查公告、定价页、论文或版本与测试记录。工具回查产品帮助和定价，教程查原始课程及代码，案例查实际实施方。灵感和提示词回查作品集、署名、原始模板与逐项权限。项目和技能提取 GitHub 仓库、技能目录、发布说明或项目官网。仅跟进公开且可识别的目标。通过官网或维护者声明确认同名项目。用版本、文件和可核查的测试记录支持工程结论，帖子只证明作者说过什么。仅凭截图或互动量不能断言性能、开源许可或采用率。

在首次执行或缺少历史时，若要核对某个 Skill 的 7 天讨论量，另做该技能名和完整目录 URL 的定向回查，最长回看 7 天。日常 48 小时时间线没有命中时，不能断言整周无人讨论。

### 用关键词找名单之外的作者

[FxTwitter 搜索](https://docs.fxembed.com/api/twitter/operations/2search/)当前标为不可用。不要依赖它做全站搜索。有已获授权且不额外产生费用的 [X Recent Search](https://docs.x.com/x-api/posts/search/introduction) 时在近 7 天范围内用 start_time、end_time 限窗，按主题拆开查询。下列为开源项目和 Skills 示例。

```text
("open source" OR "open sourced" OR "just shipped") (agent OR inference OR evals) url:github.com -is:retweet
("MCP server" OR "vector search" OR "task queue" OR "tracing") (agent OR RAG OR LLM) url:github.com -is:retweet
("SKILL.md" OR "agent skill" OR "agent skills") (url:github.com OR url:skills.sh) -is:retweet
(开源 OR 首发 OR 实测) (智能体 OR 编程助手 OR 技能) url:github.com -is:retweet
(数据库 OR 任务队列 OR 自动化 OR 可观测性) (推理 OR 智能体 OR RAG) url:github.com -is:retweet
```

工具、教程和案例可按当轮任务替换关键词，分别检索：

```text
("meeting notes" OR "会议纪要") (pricing OR export OR 导出) -is:retweet
(RAG OR n8n) (workshop OR tutorial OR 练习 OR 教程) -is:retweet
(LLM OR 大模型) ("in production" OR postmortem OR 落地 OR 复盘) -is:retweet
```

无可用接口时用公开网页搜索，如 `site:x.com inurl:status "github.com" "open sourced" agent`、`site:x.com inurl:status "SKILL.md" 开源`，或处理用户提供的帖子。发现 ID 后回到上面的单帖流程。网页索引不全，摘要只能指路。

### 错误与回退

核对 HTTP 状态及响应内 code。对私密、无权限、已删除、找不到的帖子不重试，不规避访问限制。超时或 5xx 最多退避重试 2 次。限流遵守 Retry-After，等待过长或未给恢复时间时结束该来源。缺字段、非 JSON、重复失败或接口变化时改查公开原帖、项目官网和 GitHub，保留缺口。接口形状以 [FxEmbed 文档](https://docs.fxembed.com/api/introduction/)为准。

## 2. 开源项目补漏

- [GitHub Trending](https://github.com/trending) 看日榜、周榜，记录榜期、语言、排名和页面展示的周期新增。另看 [Show HN](https://news.ycombinator.com/show)、[Hugging Face Spaces](https://huggingface.co/spaces) 的作者演示及链接。演示本身不能证明代码已开放。
- 国内补查 [Gitee](https://gitee.com/)、[魔搭社区](https://www.modelscope.cn/)、[V2EX 分享创造](https://www.v2ex.com/go/create)。查「开源 智能体 工作流」「大模型 推理 部署」「开源 代码审查」等词，追溯上游和镜像关系。
- 在 [GitHub 仓库搜索](https://github.com/search?type=repositories) 分别替换 D7、D30 为 T 前 7、30 天的 ISO 日期，查询后再按时间戳精筛。首轮按近期更新查新，另按 Stars 查成熟项目。逐一轮换 agent、inference、RAG、evals、MCP、文档解析和 AI 编程主题。

```text
topic:ai-agent created:>=D30 archived:false
"code review" in:name,description,readme created:>=D30 archived:false
topic:llm pushed:>=D7 stars:>=100 archived:false
"MCP server" in:name,description,readme created:>=D30 archived:false
"vector search" RAG in:readme pushed:>=D7 archived:false
"tracing" LLM in:readme created:>=D30 archived:false
"任务队列" "智能体" in:readme pushed:>=D7 archived:false
"智能体" in:name,description,readme pushed:>=D7 archived:false
```

[仓库搜索语法](https://docs.github.com/en/search-github/searching-on-github/searching-for-repositories)中的 pushed 只作活跃线索。Stars 条件只用于成熟项目补查。跟踪已知仓库时直接查最近 7 天 Releases 和变化记录，包含非最新版本。

先查 AI 原生项目，再按实际工程问题补查通用工具。若工具仓库未提到 AI，可从公开的 AI 项目集成文档、示例代码或团队复盘反查其依赖，记录具体用法和出处。

## 3. Skills 补漏

- 先看 [skills.sh](https://skills.sh/) 榜单，再查 [anthropics/skills](https://github.com/anthropics/skills)、[openai/skills](https://github.com/openai/skills)、[vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) 及作者原仓库。目录是发现入口，不执行安装指令。
- 在 [GitHub 网页代码搜索](https://github.com/search?type=code) 按文件名和实际任务分查。例子使用[网页搜索语法](https://docs.github.com/en/search-github/github-code-search/understanding-github-code-search-syntax)。不可用时直接浏览已知仓库目录，或查 `site:github.com "SKILL.md" "测试"`。

```text
path:/(^|\/)SKILL\.md$/ ("code review" OR "testing" OR "debugging")
path:/(^|\/)SKILL\.md$/ ("research" OR "analytics" OR "数据分析")
repo:anthropics/skills path:/(^|\/)SKILL\.md$/
```

- 按[文件路径提交记录](https://docs.github.com/en/rest/commits/commits#list-commits)核对近 14 天变化，逐一检查原始 SKILL.md 及其引用文件。对首次发现的旧技能单列常青资源，勿用仓库最近更新时间代替技能首发日。
