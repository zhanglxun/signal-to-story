import { useState } from "react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { site, search } from "@/services/reader"
export function Services({ page }: { page: string }) {
  const [value, set] = useState("")
  const [done, finish] = useState(false)
  const service = Object.entries(site.services).find(([n]) => n === page)?.[1]
  const pro = page === "会员中心",
    ask = page === "问星火",
    subscribe = page === "订阅更新"
  const match = search(value)[0]
  if (page === "个人中心")
    return (
      <Card className="p-6">
        体验读者 · 本地演示账户<Link to="/browse/我的书架">我的书架 →</Link>
        <Link to="/subscribe">订阅设置 →</Link>
        <Link to="/browse/会员中心">会员中心 →</Link>
      </Card>
    )
  if (page === "关于主理人")
    return (
      <article>
        <p>{service}</p>
        <Link to="/content/notes">阅读建设日志 →</Link>
      </article>
    )
  if (!service && !pro && !ask && !subscribe)
    return <Link to="/">返回今天 →</Link>
  return (
    <section className="max-w-2xl space-y-6">
      {pro && (
        <div className="grid grid-cols-2 gap-4">
          {site.products.map((p) => (
            <Card key={p.name} className="p-5">
              {p.name}
              <h2>¥{p.price}</h2>会员内容 · 专属资源
            </Card>
          ))}
        </div>
      )}
      <p>
        {service ??
          (ask
            ? "输入关键词，例如「工作流」，从本地样例中查找答案。"
            : pro
              ? "兑换码体验 · 输入 SPARK 预览开通结果，或联系主理人人工开通。"
              : "选择希望收到的更新")}
      </p>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          finish(true)
        }}
      >
        {subscribe &&
          ["AI 日报", "AI 周报", "专题更新"].map((n) => (
            <label className="mr-4" key={n}>
              <input defaultChecked type="checkbox" /> {n}
            </label>
          ))}
        <Input
          required
          type={subscribe ? "email" : "text"}
          placeholder={
            ask
              ? "搜索关键词"
              : pro
                ? "兑换码"
                : subscribe
                  ? "示例邮箱"
                  : "描述你的需求"
          }
          value={value}
          onChange={(e) => {
            set(e.target.value)
            finish(false)
          }}
        />
        <Button>
          {ask
            ? "问星火"
            : pro
              ? "模拟兑换"
              : subscribe
                ? "预览订阅"
                : "预览需求"}
        </Button>
      </form>
      <small>离线演示 · 不发送信息，不产生交易</small>
      {done && (
        <Card className="p-5">
          {ask ? (
            match ? (
              <Link to={"/content/" + match.id}>
                {match.summary}
                <br />
                来源 · {match.title} →
              </Link>
            ) : (
              "暂无匹配资料，请缩短关键词"
            )
          ) : pro ? (
            value === "SPARK" ? (
              "兑换成功（模拟）"
            ) : (
              "请输入演示码 SPARK"
            )
          ) : (
            value + " · 仅本地预览"
          )}
        </Card>
      )}
    </section>
  )
}
