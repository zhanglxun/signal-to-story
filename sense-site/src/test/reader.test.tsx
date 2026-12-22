import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createMemoryRouter, RouterProvider } from "react-router"
import { it, expect, vi, afterEach } from "vitest"
import { routes } from "@/app/routes"
import { AppProviders } from "@/app/providers"
import { site, findStory } from "@/services/reader"
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})
function openReader(path: string) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {})
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return userEvent.setup()
}
it("resolves all mock references and unique slugs", () => {
  expect(new Set(site.entries.map((i) => i.id)).size).toBe(site.entries.length)
  for (const id of [...site.daily, ...site.entries.flatMap((i) => i.related)])
    expect(findStory(id)).toBeDefined()
})
it("saves a story to the local bookshelf", async () => {
  const user = openReader("/content/agent")
  await user.click(screen.getAllByRole("button", { name: "收藏" })[0])
  await user.click(screen.getAllByRole("link", { name: "我的书架" })[0])
  expect(
    await screen.findByText("发现更多内容", { exact: false }),
  ).toBeInTheDocument()
  expect(screen.getByText(site.entries[0].title)).toBeInTheDocument()
})
it("searches only local content", async () => {
  const request = vi.spyOn(globalThis, "fetch")
  const user = openReader("/search")
  await user.type(screen.getByRole("textbox"), "Claude Code")
  expect(screen.getByText(site.entries[1].title)).toBeInTheDocument()
  expect(screen.queryByText(site.entries[0].title)).toBeNull()
  expect(request).not.toHaveBeenCalled()
})
it("shows the agreed menu in order", () => {
  openReader("/")
  const menu = screen.getByRole("navigation", { name: "主菜单" })
  expect(
    Array.from(menu.querySelectorAll("details"), (group) => [
      group.querySelector("summary")?.textContent,
      Array.from(group.querySelectorAll("a"), (a) => a.textContent),
    ]),
  ).toEqual([
    ["发现", ["AI 日报", "AI 解读", "AI 周报", "专题"]],
    ["开发与实践", ["AI 编程", "开源项目", "教程课程", "案例库"]],
    ["工具与创意", ["AI 工具", "提示词", "Skills", "灵感库"]],
    ["视听主理人", ["视频", "播客", "随笔"]],
    ["我的", ["我的书架", "问星火", "会员中心"]],
    ["了解合作", ["关于我们", "联系合作"]],
  ])
})
it("opens and closes the sample account in the lower left", async () => {
  const user = openReader("/")
  await user.click(screen.getByRole("button", { name: "登录 / 免费注册" }))
  await user.click(screen.getByRole("button", { name: /体验读者/ }))
  await user.click(await screen.findByRole("button", { name: "退出登录" }))
  expect(
    screen.getByRole("button", { name: "登录 / 免费注册" }),
  ).toBeInTheDocument()
})
