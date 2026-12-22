import pages from "@/config/pages.json"
import { path } from "./navigation"

export const texts: Record<string, string[]> = pages
/** Live mode only: entries that are in the menu but whose feature does not exist yet. */
export const planned: Record<
  string,
  { text: string; to: string; link: string }
> = {
  问星火: {
    text: "站内问答正在筹备。现在可以先用搜索查找文章。",
    to: "/search",
    link: "去搜索",
  },
  会员中心: {
    text: "会员功能正在筹备，目前已发布的内容都可以免费阅读。",
    to: "/explore",
    link: "浏览全部内容",
  },
  个人中心: {
    text: "登录与注册正在筹备。现在的收藏保存在当前浏览器，不会跨设备同步。",
    to: path("我的书架"),
    link: "打开我的书架",
  },
}
export const isInfoPage = (page: string) => Object.hasOwn(texts, page)
export const isPlannedPage = (page: string) => Object.hasOwn(planned, page)
