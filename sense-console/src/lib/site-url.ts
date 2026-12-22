/** 读者站地址。本地开发默认指向 Live 读者站；线上构建必须设置 VITE_SITE_URL，否则不显示链接。 */
const base = (
  import.meta.env.VITE_SITE_URL ||
  (import.meta.env.DEV ? "http://127.0.0.1:5197" : "")
).replace(/\/+$/, "")

export function siteArticleUrl(slug?: string | null): string | null {
  return base && slug ? `${base}/content/${encodeURIComponent(slug)}` : null
}
