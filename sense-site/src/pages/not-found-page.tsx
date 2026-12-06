import { Link } from "react-router"

import { usePageTitle } from "@/hooks/use-page-title"

export function NotFoundPage({
  message = "它可能已经移动，或暂时不可用。",
}: {
  message?: string
}) {
  usePageTitle("页面不存在")
  return (
    <div className="editorial-page-head">
      <span className="editorial-kicker">NOT FOUND</span>
      <h1>没有找到这个页面。</h1>
      <p>{message}</p>
      <Link className="editorial-text-link" to="/">
        返回首页
      </Link>
    </div>
  )
}
