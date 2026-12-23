# 视频与播客选题

本页用于发现和审核线索。复用[总入口的额度和输出](../SKILL.md)、[统一排序和去重](selection.md)、[X 与 FxTwitter](discovery.md)、[按用途核权](rights-testing.md)。以下是手动试行节奏，不创建订阅或定时任务。

| 栏目 | 窗口、节奏 | 选题单位和优先级 |
|---|---|---|
| 视频 `video` | 近 7 天，每日一次 | 一条完整视频或能单独说明问题的原创短演示。优先真实操作、有失败和修复过程、能看清输入输出的内容 |
| 播客 `podcast` | 近 14 天，每周两次 | 一个完整单集，含视频播客。优先亲历者讲具体决策、代价、复盘及未解问题 |

分别记录首次发布、录制、实质修订、访问时间与时区。补传、改标题、切片引流、旧稿配音不刷新窗口。旧录音新公开需提示时差，产品能力另查当前文档。没有合格项时输出缺口与下轮线索，不用预告或旧闻凑数。

## 1. 重点频道和发现入口

下列为轮查建议，不是白名单。按问题选中英文来源，每轮兼顾发布方、实作者与独立访谈。先低成本取标题、作者、时间和章节，归并后才展开内容。通过节目官网、频道介绍、活动议程或作者互链核实身份。

| 平台 | 第一轮优先对象 | 检索与核验 |
|---|---|---|
| YouTube | [AI Engineer](https://www.youtube.com/@aiDotEngineer) 的工程演讲、[Andrej Karpathy](https://www.youtube.com/@AndrejKarpathy) 和 [Stanford Online](https://www.youtube.com/@stanfordonline) 的原理课、[Apurv Khare](https://www.youtube.com/@ApurvKhare) 的开发演示、[OpenAI](https://www.youtube.com/@OpenAI) 和 [Claude](https://www.youtube.com/@claude) 的官方演示 | 查频道视频、直播回放、播放列表，按上传时间筛选。记录视频 ID、频道 ID、讲者、时长、章节。大会录播反查议程与讲者材料，产品效果查版本、代码及评测 |
| B 站 | [跟李沐学AI](https://space.bilibili.com/1567748478) 论文精读、[同济子豪兄](https://space.bilibili.com/1900783) 项目实践。补查王树森、Datawhale 的系列课，创意技术可从[布隆的龙虾的投稿](https://www.bilibili.com/video/BV1q5UqzMEzG/)找原始实验 | 站内按最新投稿、UP 主和合集查。核 UID、BV、分 P、首发/转载说明、简介、置顶更正与项目仓库。搬运和字幕组版本沿署名回查原片。成本折算须查账单口径 |
| X | [@swyx](https://x.com/swyx)、[@latentspace](https://x.com/latentspace) 跟工程会议和访谈，[@lexfridman](https://x.com/lexfridman) 找长访谈，[@OpenAIDevs](https://x.com/OpenAIDevs)、[@ClaudeDevs](https://x.com/ClaudeDevs) 找开发演示，[@dotey](https://x.com/dotey) 找中文作者与原始出处 | 先查作者时间线和回复。按 FxTwitter 共用预算回看至多 7 天，播客剩余窗口由 RSS 和节目页补足。留 X 原帖和直接上级帖，追完整节目、讲者和更正。媒体字段只证明有附件 |
| 小宇宙 | [硅谷101 · 泓君](https://www.xiaoyuzhoufm.com/podcast/5e5c52c9418a84a04625e6cc) 访谈与技术判断、[42章经 · 曲凯](https://www.xiaoyuzhoufm.com/podcast/648b0b641c48983391a63f98) 创业经营、[晚点聊](https://www.xiaoyuzhoufm.com/podcast/61933ace1b4320461e91fd55) 公司决策、[十字路口 Crossing](https://www.xiaoyuzhoufm.com/podcast/60502e253c92d4f62c2a9577) 产品实践 | 按节目、嘉宾、产品名搜单集。核节目 ID、单集 ID、主播、嘉宾在录制时的职位、录制日、时间轴、赞助与资料链接。节目说明和听众评论均不充当原话 |
| RSS | [Latent Space](https://api.substack.com/feed/podcast/1084089.rss) 关注 swyx、Alessio Fanelli 和 Forward Deployed 的 Basil Chatha，[Practical AI](https://changelog.com/practicalai/feed) 关注工程落地，[TWIML · Sam Charrington](https://feeds.megaphone.fm/MLN2155636147) 关注模型评估，[Lex Fridman](https://lexfridman.com/feed/podcast/) 按嘉宾筛选 | 从节目官网确认订阅地址。解析 item 的 guid、link、pubDate、duration、enclosure 的类型、章节和 transcript。对照当集署名，不能默认所有主持人都在场。优先给人可打开的单集页 |

### 可直接套用的检索式

把日期换成本轮窗口，检索引擎日期只作粗筛，以原页为准。X 关键词用于站内或已获授权的检索服务，不依赖 FxTwitter 全站搜索。

```text
site:youtube.com/watch ("agent evals" OR "MCP") (walkthrough OR postmortem) after:YYYY-MM-DD
site:bilibili.com/video (智能体 OR AI编程) (实测 OR 踩坑 OR 源码)
(from:swyx OR from:latentspace OR from:lexfridman) ("full episode" OR transcript OR youtu.be)
(from:ClaudeDevs OR from:OpenAIDevs OR from:dotey) (demo OR 演示 OR 复盘)
site:xiaoyuzhoufm.com/episode (创始人 OR 工程负责人) (成本 OR 失败 OR 落地)
"嘉宾姓名" "项目名" (transcript OR slides OR repo OR 勘误 OR 时间轴)
```

RSS 在标题和说明中匹配 agent、evaluation、inference、deployment、pricing、智能体、部署、组织、定价、复盘，结合原站及嘉宾身份补查。按[作者维护](x-authors.md)从嘉宾、讲者主页和原始项目反查新作者，列代表作、纠错及商业关系，不自动关注账号。记录地区、登录限制、失效链接、查询截断与缺页，失败不记成零更新。

## 2. 归并到原节目

1. 去追踪参数，保留分 P、集号和版本。YouTube 的 Shorts、直播回放、短链、嵌入和带时间参数的链接按 `youtube:{video_id}`，B 站按 `bilibili:{BV}:p{序号}`，X 独立首发按 `x:{status_id}`。时间戳存为证据。分 P 同一任务合为一期。
2. 播客优先 `podcast:{稳定节目键}:{原始GUID}`，保留大小写，不将 GUID 当下载链接。无 RSS 时用 `podcast:xiaoyuzhou:{episode_id}` 或节目官网单集 ID。迁移 RSS 时先核[订阅地址和 GUID](https://podcasters.apple.com/support/837-change-the-rss-feed-url)，记录新旧别名。时效签名、动态广告和 CDN 更换不产生新集。
3. 同节目、嘉宾、集号或规范化标题相符，发布日期相差不超过 7 天、时长差不超过 10% 时优先人工比对章节和开场。此为找相似项的线索，不能自动合并。超界也要检查剪辑、翻译和延迟分发。原站互链或至少两处独特段落对应后合并。短剪、字幕版和宣发帖附在原集下。
4. 同一对话的音频、视频、RSS、X 切片只占播客一席。画面是理解操作的必要条件时选视频。可验收课程按教程，核心为实施结果按案例，核心为新闻影响按解读。只有新增独立材料和读者任务才另立关联选题。单集首次事件键用 `{entity_key}:original`，实质改版追加版本，补字幕或重传仅补证。查历史时同时比对别名与原链接。

## 3. 字幕、逐字稿和回听

依次查作者提供的定稿或勘误、节目页与订阅源、平台可见字幕、人工听看。逐字稿、编辑整理稿、自动识别、翻译字幕、演讲提纲和节目说明分别标记。记录语言、提供方、人工或机器、可见范围、时间基准、缺段、说话人和查阅时间，未知填 null。

- YouTube 从[显示转写文稿](https://support.google.com/youtube/answer/15930243?hl=zh-Hans)定位有字幕的视频。核对原语言与自动翻译。[captions.download](https://developers.google.com/youtube/data/reference/rest/v3/captions/download) 要求调用者有编辑视频的权限。对外部视频不假定有下载权限。
- B 站先看原稿简介、章节、作者附稿与播放器可见 CC，按分 P 分别定位。X 看原帖字幕、串帖补充和完整节目。小宇宙查单集说明、文稿入口和作者附链。无公开稿则标“未取得”，不能从章节扩写逐字稿。
- RSS 查 [podcast:transcript](https://podcasting2.org/docs/podcast-namespace/tags/transcript) 的 url、type、language、rel。可访问时核 VTT/SRT 时间码、JSON 段落或作者 HTML/TXT。只有链接就标“未读”，读过局部列时间段。音频与视频片头、动态广告可能不同，不套用另一版时间码。
- 短演示重点推荐前看完。长节目先核开头、核心论据、反例或结尾，至少三处。查原话须逐处回放前后语境，核说话人、否定词、产品名、数字、单位及比较基线。字幕冲突以实际音画和作者更正为准。没核原声只用间接概述。不能由一段推断全片。
- 外部音视频不因可播放就下载或送交识别。自有或明确获准的素材另经授权与预算确认后交独立 worker 转写，记录识别版本、说话人、时间码与校订人。第三方处理、留存、导出需逐项获准。无权限时只给原链接、定位和待听问题，不绕过登录、付费或播放限制。

## 4. 质量和证据门槛

- **筛选**。可定位的原始单集、发布方和主要作者、日期、一个明确读者决策，以及至少两处具体章节或可检查的论据。独立短演示可用全段时长、明确任务和作者补充说明替代章节。只有简介时须有详细章节或相应资料，核验备注标明未观看或收听。A 模式交审核线索，B 模式仅写有充分资料支持的独立导读。只有封面、热度或空泛标题先观察。
- **内容判断**。视频核输入、环境、实际操作、输出与失败边界，检查快剪、人工干预和未展示步骤。播客核谁亲历了什么、做过哪些取舍、可追溯结果和反例，区分主持人设问、嘉宾主张、引用和推测。用官方版本、论文、代码、账单或使用方材料验证关键事实。商业合作、关联投资与厂商身份明示。
- **排序**。通过硬条件后沿用六项评分。证据只来自简介、字幕片段或宣发时降低证据分，存疑数字不作标题结论。同分优先已核原声或操作、可复现、有勘误和独立材料者，再兼顾语言和主题。播放量只记录平台与观察时间，不跨平台累计。来源不清、关键事实冲突先观察，盗播、冒名、空洞推广、相同搬运淘汰。
- **外发前**。编辑复看拟推荐的关键段落、回查事实与用途授权，记录实际覆盖范围。要写全片评价须完整看听。评测性断言必须有相应证据，不能将宣传或局部抽样写成本站实测。证据不足以支撑完整评价时，缩窄为有依据的导读并标明范围。连导读也缺少依据时只报观察，不能补写不存在的情节。

## 5. 外部推荐、星火工厂自制和授权

| 来源 | 判断和可交付物 |
|---|---|
| 外部推荐 `external_pick` | 他人制作。保留节目、作者与分工、原站链接、时间点、独立撰写的推荐理由和未核事项。精选、翻译、加字幕、转发或星火成员作为嘉宾均不会自动变成自制。A 提交原始链接，B 写独立中文导读并链接原作 |
| 星火工厂自制 `studio_original` | 有内部立项、主创责任、脚本与录制或制作来源、素材清单和权利依据。由内部选题或已有制作记录进入流程，外部采集不得自动打此标记。借鉴外部事件须关联原证据。自制节目分发到多个平台时按内部节目和集号去重 |
| 联制或授权分发 | 记录实际制作方、合同角色和可用平台。联制归属不清先观察，授权转载保留外部来源。制作归属与可用权利分别核验 |

按[授权规则](rights-testing.md)逐项检查录音、画面、封面、截图、配乐、讲义、嘉宾声音肖像、字幕与译文。核对链接、嵌入、复制、剪辑、转写、模型处理、翻译、商业分发的依据、期限、区域及署名。公开可见、RSS enclosure、平台字幕或 API 返回不代表可再发行。引用按[著作权法](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html)核目的、必要范围、署名与影响，不设通用的安全秒数。自制节目另核受访者同意、剪辑与分发范围、声音合成许可及[生成合成内容标识](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)。疑义交人复核。

[当前发布契约](../../../../sense-console/src/contracts/site-publish.ts)要求视频有视频媒体、播客有音频媒体。外部观看页可作来源链接。不可将网页、临时播放地址或外部 RSS 附件塞进媒体字段。B 模式缺少可发布媒体时，保留原视频或播客来源分类，按[成稿规则](prepared-drafts.md)写有独立内容的图文导读，选符合正文的读者站栏目并明确告知用户。指定必须原生播放但缺素材时报告受阻。自制也须经人工审核和发布。

### 边界示例

- 一期 YC 访谈同时在 RSS、节目官网、YouTube 和 X 出现，合并到播客。只抽读两段 VTT，审阅范围写明时间码，原声待核。
- 作者写出三个场景和订阅折算价格，只核简介则列一条待看视频，要求核账单和人工成本，不称为低成本实测。
- 星火工厂依据外部报道独立策划并录制中文讨论，另建自制单集，保留报道出处。将原访谈翻译配音仍需核原作的改编与传播许可。
