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
  for (const id of [
    ...site.daily,
    ...Object.values(site.filters).flat(),
    ...site.entries.flatMap((i) => i.related),
  ])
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
