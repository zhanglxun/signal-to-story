import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: false,
  getSupabaseEndpointHostname: () => null,
}))

import { AppShell, SIDER_COLLAPSED_STORAGE_KEY } from "@/components/layout/app-shell"
import { CONSOLE_VERSION } from "@/config/navigation"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AppearanceProvider } from "@/features/appearance/appearance-context"
import { AuthContext, type AuthContextValue } from "@/features/auth/auth-context"

const SIGNED_IN: AuthContextValue = {
  user: { id: "user-1", email: "editor@example.test", displayName: "Editor" },
  isLoading: false,
  isConfigured: true,
  isRecoverySession: false,
  signIn: async () => undefined,
  signOut: async () => undefined,
  resetPassword: async () => undefined,
  updateDisplayName: async () => undefined,
  updatePassword: async () => undefined,
}

beforeAll(() => {
  if (typeof Element !== "undefined" && !Element.prototype.getAnimations) {
    Element.prototype.getAnimations = () => []
  }
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
})

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

function RouteProbe() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <div>
      <output data-testid="current-pathname">{pathname}</output>
      <button type="button" onClick={() => navigate(-1)}>
        后退
      </button>
      <button type="button" onClick={() => navigate(1)}>
        前进
      </button>
      <button type="button" onClick={() => navigate("/work-items/item-88")}>
        进入事项详情
      </button>
    </div>
  )
}

function renderShell(initialEntries: string[] = ["/dashboard"], initialIndex?: number) {
  return render(
    <ThemeProvider defaultTheme="light">
      <AppearanceProvider>
        <AuthContext.Provider value={SIGNED_IN}>
          <MemoryRouter initialEntries={initialEntries} initialIndex={initialIndex}>
            <TooltipProvider>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="*" element={<RouteProbe />} />
                </Route>
              </Routes>
            </TooltipProvider>
          </MemoryRouter>
        </AuthContext.Provider>
      </AppearanceProvider>
    </ThemeProvider>,
  )
}

describe("Sidebar V2 (S1-S4)", () => {
  it("S1: renders all five modules together in order and displays console version at bottom-left", () => {
    renderShell(["/dashboard"])

    const rail = screen.getByRole("complementary", { name: "一级模块" })
    const mainNav = within(rail).getByRole("navigation", { name: "主导航模块" })

    expect(
      within(mainNav)
        .getAllByRole("button")
        .map((btn) => btn.textContent),
    ).toEqual(["工作台", "内容", "知识", "视频", "系统"])

    expect(within(mainNav).getByRole("button", { name: "工作台" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(within(rail).getByLabelText(`当前版本 v${CONSOLE_VERSION}`)).toHaveTextContent(
      `v${CONSOLE_VERSION}`,
    )
  })

  it("S2 & S3: collapses and expands AppSider while persisting preference in localStorage", () => {
    const { unmount } = renderShell(["/work-items"])

    const sider = screen.getByRole("complementary", { name: "内容菜单" })
    expect(sider).not.toHaveAttribute("aria-hidden", "true")

    fireEvent.click(within(sider).getByRole("button", { name: "收起菜单" }))
    expect(localStorage.getItem(SIDER_COLLAPSED_STORAGE_KEY)).toBe("true")
    expect(screen.getByRole("button", { name: "展开菜单" })).toBeInTheDocument()

    // Simulate page refresh: compact preference is restored from localStorage.
    unmount()
    renderShell(["/work-items"])
    expect(screen.getByRole("button", { name: "展开菜单" })).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "展开菜单" }))
    expect(localStorage.getItem(SIDER_COLLAPSED_STORAGE_KEY)).toBe("false")
    expect(screen.getByRole("complementary", { name: "内容菜单" })).not.toHaveAttribute(
      "aria-hidden",
      "true",
    )
  })

  it("S3: hovering rail items in compact mode opens floating secondary menu without jumping routes", () => {
    vi.useFakeTimers()
    localStorage.setItem(SIDER_COLLAPSED_STORAGE_KEY, "true")
    renderShell(["/work-items"])

    const rail = screen.getByRole("complementary", { name: "一级模块" })
    const knowledgeBtn = within(rail).getByRole("button", { name: "知识" })

    // Hovering "知识" opens its floating menu, while pathname and active primary module stay on "/work-items" ("内容").
    fireEvent.mouseEnter(knowledgeBtn)
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/work-items")
    expect(within(rail).getByRole("button", { name: "内容" })).toHaveAttribute(
      "aria-current",
      "page",
    )

    const flyout = screen.getByRole("complementary", { name: "知识浮动菜单" })
    expect(within(flyout).getByRole("link", { name: "写作规范" })).toBeInTheDocument()
    expect(within(flyout).getByRole("link", { name: "提示词与图例" })).toBeInTheDocument()

    // Moving cursor from AppRail into flyout cancels close timer and keeps flyout open.
    fireEvent.mouseLeave(rail)
    fireEvent.mouseEnter(flyout)
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(screen.getByRole("complementary", { name: "知识浮动菜单" })).toBeInTheDocument()

    // Clicking a secondary link inside flyout navigates and closes the flyout.
    fireEvent.click(within(flyout).getByRole("link", { name: "提示词与图例" }))
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/intake/prompts")
    expect(screen.queryByRole("complementary", { name: "知识浮动菜单" })).not.toBeInTheDocument()
    expect(within(rail).getByRole("button", { name: "知识" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it("S3: supports keyboard arrow navigation into compact flyout and Escape/ArrowLeft exit", () => {
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0)
        return 1
      })

    localStorage.setItem(SIDER_COLLAPSED_STORAGE_KEY, "true")
    renderShell(["/dashboard"])

    const rail = screen.getByRole("complementary", { name: "一级模块" })
    const workspaceBtn = within(rail).getByRole("button", { name: "工作台" })
    const contentBtn = within(rail).getByRole("button", { name: "内容" })

    act(() => {
      workspaceBtn.focus()
    })
    expect(screen.getByRole("complementary", { name: "工作台浮动菜单" })).toBeInTheDocument()

    // ArrowDown moves focus to "内容" and switches flyout preview without navigating.
    fireEvent.keyDown(workspaceBtn, { key: "ArrowDown" })
    expect(contentBtn).toHaveFocus()
    const contentFlyout = screen.getByRole("complementary", { name: "内容浮动菜单" })
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/dashboard")

    // ArrowRight moves focus into the first secondary link of the flyout.
    fireEvent.keyDown(contentBtn, { key: "ArrowRight" })
    const firstLink = within(contentFlyout).getByRole("link", { name: "事项" })
    expect(firstLink).toHaveFocus()

    // ArrowDown inside flyout moves to the next secondary link.
    fireEvent.keyDown(contentFlyout, { key: "ArrowDown" })
    expect(within(contentFlyout).getByRole("link", { name: "已发布稿件" })).toHaveFocus()

    // Escape closes the flyout and returns focus to the triggering rail button.
    fireEvent.keyDown(contentFlyout, { key: "Escape" })
    expect(screen.queryByRole("complementary", { name: "内容浮动菜单" })).not.toBeInTheDocument()
    expect(contentBtn).toHaveFocus()

    rafSpy.mockRestore()
  })

  it.each([
    ["/system/accounts", "组织与账号"],
    ["/readers/plans", "套餐与权益"],
    ["/readers/orders?userId=u1", "会员订单"],
    ["/readers/codes", "激活码"],
  ])("highlights only the matching reader link for %s", (path, label) => {
    renderShell([path])
    const menu = within(screen.getByRole("complementary", { name: "系统菜单" }))
    expect(menu.getAllByRole("link", { current: "page" })).toEqual([menu.getByRole("link", { name: label })])
  })

  it("S4: keeps two-level active highlights accurate across detail routes, module switching, back/forward, and prefix collisions", () => {
    renderShell(
      ["/dashboard", "/work-items/item-42", "/intake/prompts", "/account"],
      1, // Start directly on detail route "/work-items/item-42" (simulates refresh on detail page)
    )

    const rail = screen.getByRole("complementary", { name: "一级模块" })

    // 1. Refresh / initial render on detail page "/work-items/item-42"
    expect(within(rail).getByRole("button", { name: "内容" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(
      within(screen.getByRole("complementary", { name: "内容菜单" })).getByRole("link", {
        name: "事项",
      }),
    ).toHaveAttribute("aria-current", "page")

    // 2. Forward to "/intake/prompts": must highlight "知识 -> 提示词与图例" (not "内容 -> 事项")
    fireEvent.click(screen.getByRole("button", { name: "前进" }))
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/intake/prompts")
    expect(within(rail).getByRole("button", { name: "知识" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(
      within(screen.getByRole("complementary", { name: "知识菜单" })).getByRole("link", {
        name: "提示词与图例",
      }),
    ).toHaveAttribute("aria-current", "page")

    // Also verify MobileNavigation drawer on "/intake/prompts" does not falsely mark "事项" active
    fireEvent.click(screen.getByRole("button", { name: "打开菜单" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByRole("link", { name: "提示词与图例" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(within(dialog).getByRole("link", { name: "事项" })).not.toHaveAttribute("aria-current")
    fireEvent.keyDown(dialog, { key: "Escape" })

    // 3. Forward to auxiliary route "/account": highlights "系统" primary module with no secondary item active
    fireEvent.click(screen.getByRole("button", { name: "前进" }))
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/account")
    expect(within(rail).getByRole("button", { name: "系统" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    const systemLinks = within(screen.getByRole("complementary", { name: "系统菜单" })).getAllByRole(
      "link",
    )
    expect(systemLinks.every((link) => !link.hasAttribute("aria-current"))).toBe(true)

    // 4. Back twice returns to "/work-items/item-42" and restores both highlights
    fireEvent.click(screen.getByRole("button", { name: "后退" }))
    fireEvent.click(screen.getByRole("button", { name: "后退" }))
    expect(screen.getByTestId("current-pathname")).toHaveTextContent("/work-items/item-42")
    expect(within(rail).getByRole("button", { name: "内容" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(
      within(screen.getByRole("complementary", { name: "内容菜单" })).getByRole("link", {
        name: "事项",
      }),
    ).toHaveAttribute("aria-current", "page")
  })
})
