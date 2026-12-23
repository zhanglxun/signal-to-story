# X 作者选择与人工维护

保留主理人确认的固定核心名单，按主题轮查。每轮可推荐新作者，新增、移除或改动核心名单均由人确认。未提供确认记录时，以下名单只作检索起点。工具另查创始人与用户，教程查讲师和示例维护者，案例查实际使用方和实施人员。

按读者问题选账号，链接指向身份核对依据或复核入口。账号只用于发现，不授予永久信源等级。未核实或账号更名时，先由机构官网、作者主页、原始仓库反查。旧页面、采访和个人自述只能提供线索。记录当次 handle、可见的稳定用户 ID、核查日期和依据。账号归属存疑时暂停署名引用。

视频和播客另查[频道、主持人与嘉宾](video-podcast.md)，以节目单集和实际制作人核对账号，跨栏共用请求预算。

## 首批轮查名单

每轮按主题优先选 3～6 个账号，尽量包含发布方、独立观察者或实作者、中文或国内来源。多栏合跑共享请求，重合账号只读一次。下列观察方向是编辑建议，未实测各账号的持续产出。

| 栏目 | 候选账号与核对入口 | 优先寻找的材料 |
|---|---|---|
| 解读 | [@OpenAI、@OpenAINewsroom](https://help.openai.com/en/articles/11725090-verifying-communications-from-openai)、[@AnthropicAI、@ClaudeAI](https://investor.anthropic.com/resources/social-media-disclosure/default.aspx) | 发布、定价、开放条件、政策变化。公告、产品号和新闻号通常同源 |
| 解读 | [@Alibaba_Qwen](https://github.com/QwenLM)、[@deepseek_ai](https://huggingface.co/deepseek-ai/DeepSeek-V3.1/blob/c0781d039fb7a1ba2abc4add0bdc293e92d2b8db/README.md?code=true)、[@huggingface](https://github.com/huggingface) | 国内模型、权重开放、许可证、部署条件，反查模型卡 |
| 解读 | [@DarioAmodei](https://investor.anthropic.com/resources/social-media-disclosure/default.aspx)、[@karpathy](https://github.com/karpathy) | 路线判断、行业分歧、研究假设。个人预测保留归属 |
| 解读 | [@ArtificialAnlys](https://artificialanalysis.ai/articles/optima)、[@simonw](https://github.com/simonw) | 外部评估、成本、模型行为与限制，查测试条件和利益关系 |
| 编程 | [@OpenAIDevs](https://developers.openai.com/blog/intro)、[@ClaudeDevs](https://www.anthropic.com/research/april-23-postmortem)、[@code](https://code.visualstudio.com/blogs/2021/06/02/build-2021) | Codex、Claude Code、VS Code 的变更、回归、权限与迁移 |
| 编程 | [@bcherny](https://lexfridman.com/boris-cherny-katelyn-lesse)、[@addyosmani](https://github.com/addyosmani)、[@steipete](https://github.com/steipete)、[@simonw](https://github.com/simonw) | 维护者说明、代码审查、Agent 工作习惯、失败与复现。核对作者是否属于发布团队 |
| 两栏 | [@dotey](https://www.baoyu.io/blog/ai-skills-future-talent)、[@ruanyf](https://github.com/ruanyf)、[@zhayujie](https://github.com/zhayujie)、[@DIYgod](https://github.com/DIYgod) | 中文讨论、技术周刊、国内工程实践与用户反馈。译介追到原文，实践追到实现 |

另按题目复核 @GoogleDeepMind、@GoogleAIDevs、@cursor 等候选，分别从 [DeepMind](https://deepmind.google/)、[Google AI](https://ai.google.dev/)、[Cursor](https://cursor.com/) 查当前指向。未核准时直接使用原站。无需为覆盖所有品牌逐号请求。

## 创作与提示词候选

按主题轮换，不代表已加入固定名单。优先找公开制作过程、参数对照和纠错的创作者。作者自己发布的整理合集仍需逐件追到原始贡献者。

| 候选与身份复核入口 | 建议关注方向 |
|---|---|
| [@op7418 归藏](https://www.guizang.ai/)、[@dotey 宝玉](https://github.com/JimLiu) | 中文排版、图解、信息设计、模板改写和多步流程。区分原创、转译和转载 |
| [@fofrAI](https://github.com/fofr)、[@heyglif](https://github.com/glifxyz)、[@replicate](https://github.com/replicate) | 生成图像、参考图、工作流与参数对照。后两项作平台线索，回查具体创作者 |
| [@Diesol Dave Clark](https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7365473922659643392/)、[@thedorbrothers 工作室](https://thedorbrothers.com/about/) | 短片、品牌影像、分镜、剪辑与后期。工作室账号须从官网另核，区分导演、委托方和出品方 |
| [@omarsar0 Elvis Saravia](https://github.com/omarsar)、[@fkadev Fatih Kadir Akın](https://github.com/f)、[@simonw](https://github.com/simonw) | 文本提示策略、结构化输出、测试反例、模板贡献者和版本记录 |

发现新作者还可从影展片尾、品牌项目分工、作品集外链、公开模板提交者和作者回复反查。优先记录具体参与角色、原始作品链接与制作说明，版权归属另核。名单评估沿用下节规则。

## 名单之外怎么找

1. 选定一条有原始材料的事件，沿原帖引用、论文作者、变更提交、Issue 的复现者与修复者查找。用 [FxTwitter 对话接口](https://docs.fxembed.com/api/twitter/operations/2conversationid/) `GET /2/conversation/{id}` 抽查公开回复，优先贴出反例、代码差异、测试环境或更正的人。不要把接口返回的部分回复当成全部讨论。
2. 反向搜索产品名、精确版本、错误原文或论文标题，搭配 `reproduced`、`regression`、`cost breakdown`、`复现`、`回滚`。检索反方及失败案例，避免只看发布团队的转发圈。找到候选后回到公开原帖和关联材料。
3. 每轮最多提出 3 位新作者。仅在有可用材料和预算时，抽查近 30 天最近 10 条相关原创，至少覆盖两个不同日期。转发、付费推广、无增量翻译不计原创。同一串只算一条。样本不足可进观察，不强行回溯或把缺失算低质。
4. **建议常看**的试行条件为抽样至少 5 条，其中至少 3 条有可查原始材料，至少 2 条提供独立实验、具体工程取舍或有证据的原创判断，抽查未发现未纠正的重大事实错误。记录正反例链接、身份关系、擅长领域与样本量。粉丝数和认证标记不参与。职务相关陈述可证明团队立场，不能当作外部独立验证。
5. 仅在报告中给出“建议常看、观察、降权”及理由。持续搬运、未披露推广或反复错误可建议降权。复盘看独有事件数、人工采纳率、证据缺口及纠错记录，分母未知时留空。禁止自动关注账号或改名单。
