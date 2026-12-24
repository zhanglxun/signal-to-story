import pages from "@/config/pages.json"

export const texts: Record<string, string[]> = pages
/** Live mode only: entries that are in the menu but whose feature does not exist yet. */
export const planned: Record<
  string,
  { text: string; to: string; link: string }
> = {
  问星火: {
    text: "跨文章问答正在筹备。想问某一篇，可以打开文章，点右下角的「问星火」（目前只对管理员开放）。",
    to: "/search",
    link: "去搜索",
  },
}
export const isInfoPage = (page: string) => Object.hasOwn(texts, page)
export const isPlannedPage = (page: string) => Object.hasOwn(planned, page)
