/**
 * 会员页文案。Live 模式的套餐、价格与权益以数据库 membership_plans 为准；
 * 默认三档与数据库初始种子一致，只用于离线演示，以及套餐读取失败时的参考展示（此时不可下单）。
 */
import type { MembershipPlanRow } from "@/features/membership/contracts"

export const DEFAULT_MEMBERSHIP_PLANS: MembershipPlanRow[] = [
  {
    plan_key: "free",
    name: "免费读者",
    tagline: "注册即享读者账号与全站公开内容",
    badge: "基础方案",
    amount_cents: 0,
    duration_days: null,
    billing_label: "/ 永久",
    benefits: [
      "阅读全部公开 AI 日报、周报与行业解读",
      "浏览开源项目、基础教程与公开案例",
      "使用基础提示词模板与本地收藏书架",
      "问星火 AI 问答（筹备中：免费每日 3 次）",
    ],
    entitlements: {
      renewal_note: "无需付费，注册即可使用",
      ask_daily_limit: "3 次 / 天（筹备中）",
      member_articles: "公开摘要",
      deep_practice: "基础档案",
      skills_templates: "公开版本",
      course_access: "免费试看",
    },
    sort_order: 10,
    is_highlighted: false,
    is_active: true,
  },
  {
    plan_key: "monthly",
    name: "星火月度会员",
    tagline: "按月灵活支持星火工厂，抢先体验规划中的会员权益",
    badge: "",
    amount_cents: 2900,
    duration_days: 30,
    billing_label: "/ 月",
    benefits: [
      "包含免费读者全部权益",
      "会员专属深度解读与工程复盘长文（筹备中）",
      "AI 编程 / 开源项目 / 工具深度实测（规划中）",
      "进阶 Skills 与可复用提示词模板（规划中）",
      "问星火 AI 问答（筹备中：会员每日 30 次）",
    ],
    entitlements: {
      renewal_note: "手动续费，不自动扣款",
      ask_daily_limit: "30 次 / 天（筹备中）",
      member_articles: "全文阅读（筹备中）",
      deep_practice: "含实测与踩坑（筹备中）",
      skills_templates: "含进阶模板（筹备中）",
      course_access: "部分单购折扣（规划）",
    },
    sort_order: 20,
    is_highlighted: false,
    is_active: true,
  },
  {
    plan_key: "annual",
    name: "星火年度会员",
    tagline: "完整年度陪伴，锁定全年更新与规划中的课程权益",
    badge: "推荐 · 省 ¥79",
    amount_cents: 26900,
    duration_days: 365,
    billing_label: "/ 年",
    benefits: [
      "包含月度会员全部权益",
      "一次开通全年有效，免去逐月续费",
      "精选入门教程课程随会员期开放（规划中）",
      "系统实战课程专属折扣（规划中）",
      "年度建设日志与内部工作流复盘合集（规划中）",
      "读者选题投票与优先答疑通道（筹备中）",
    ],
    entitlements: {
      renewal_note: "手动续费，不自动扣款",
      equivalent_monthly: "折合 ¥22.4 / 月",
      ask_daily_limit: "30 次 / 天（筹备中）",
      member_articles: "全文阅读（筹备中）",
      deep_practice: "含实测与踩坑（筹备中）",
      skills_templates: "含进阶模板与合集（筹备中）",
      course_access: "精选入门课 + 折扣（规划）",
    },
    sort_order: 30,
    is_highlighted: true,
    is_active: true,
  },
]

/** 对比表的固定权益行；各列取对应套餐的 entitlements 字段，未配置显示「—」。 */
export const MEMBERSHIP_COMPARISON: {
  item: string
  entitlement: string
  /** 与套餐无关、人人都有的权益 */
  fallback?: string
}[] = [
  // 公开内容对匿名访客开放，任何档位都包含。
  {
    item: "公开日报、周报与资讯",
    entitlement: "public_content",
    fallback: "全部免费",
  },
  { item: "会员专属深度解读与复盘", entitlement: "member_articles" },
  { item: "AI 编程 / 开源项目 / 工具深度实测", entitlement: "deep_practice" },
  { item: "Skills 与进阶提示词模板", entitlement: "skills_templates" },
  { item: "教程课程权益", entitlement: "course_access" },
  { item: "问星火 AI 问答额度（筹备中）", entitlement: "ask_daily_limit" },
]

export const SUBSCRIPTION_FLOW_STEPS = [
  {
    step: "01",
    title: "登录读者账号",
    detail: "通过邮箱验证码登录，权益绑定到当前邮箱。",
  },
  {
    step: "02",
    title: "在线支付或激活码",
    detail: "支持微信/支付宝下单；在线收款未接入时，使用激活码或人工开通。",
  },
  {
    step: "03",
    title: "服务端确认收款",
    detail: "由服务端核对订单与金额后记账，页面自动刷新状态。",
  },
  {
    step: "04",
    title: "开通并记录权益",
    detail: "订单写入有效期，到期不自动扣费，可随时手动续费。",
  },
]

export const PAYMENT_CONFIG = {
  merchantName: "速睿森视",
  supportContact: "需要核销或人工开通，请通过「联系合作」页面联系主理人。",
  notConfiguredNotice:
    "当前未接入在线支付，请勿付款，请联系主理人核销或人工开通",
  channels: [
    { id: "wechat_pay", label: "微信支付" },
    { id: "alipay", label: "支付宝" },
  ],
} as const

export const MEMBERSHIP_FAQ = [
  {
    q: "会悄悄自动续费扣款吗？",
    a: "不会。付费会员均为手动续费，不会未经确认自动扣款。",
  },
  {
    q: "付款或激活后多久生效？",
    a: "激活码核销成功后立即生效；在线支付在服务端确认收款后生效；人工开通会在核对后写入对应有效期。",
  },
  {
    q: "会员专属内容现在能看到吗？",
    a: "还不能。会员专属深度解读、问星火会员额度和精选课程仍在筹备或规划中，开通前请知悉。",
  },
  {
    q: "会员到期后，我的收藏会丢失吗？",
    a: "不会。书架收藏保存在本机浏览器，与会员有效期无关。",
  },
  {
    q: "可以开具发票吗？",
    a: "暂不支持开票，后续开放后另行通知。",
  },
  {
    q: "可以进行企业团队采购吗？",
    a: "团队多席位、企业 AI 咨询与培训合作，请前往「联系合作」页面说明需求与预算。",
  },
]
