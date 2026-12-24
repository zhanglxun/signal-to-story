import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Routes, Route } from "react-router"
import { beforeEach, expect, it, vi } from "vitest"
import { RequireAuth } from "@/features/auth/require-auth"
import { ForbiddenPage } from "@/pages/forbidden-page"
import { AuthContext } from "@/features/auth/auth-context"

const database = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  neq: vi.fn(),
  limit: vi.fn(),
}))
vi.mock("@/lib/supabase", () => ({ isSupabaseConfigured: true, getSupabaseClient: () => database }))
const signOut = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  database.from.mockReturnThis()
  database.select.mockReturnThis()
  database.eq.mockReturnThis()
  database.neq.mockReturnThis()
})

function mount(isConfigured = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <AuthContext.Provider
          value={{
            user: { id: "reader", displayName: "读者" },
            isConfigured,
            isLoading: false,
            isRecoverySession: false,
            signOut,
            signIn: vi.fn(),
            updateDisplayName: vi.fn(),
            updatePassword: vi.fn(),
            resetPassword: vi.fn(),
          }}
        >
          <Routes>
            <Route element={<RequireAuth />}>
              <Route path="/dashboard" element={<p>后台内容</p>} />
            </Route>
            <Route path="/forbidden" element={<ForbiddenPage />} />
            <Route path="/login" element={<p>登录页</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

it("等待真实成员查询，空结果进入 forbidden，退出后回到登录页", async () => {
  database.limit.mockResolvedValue({ data: [], error: null })
  mount()
  expect(screen.queryByText("后台内容")).toBeNull()
  expect(await screen.findByRole("heading")).toHaveTextContent("你没有访问这个空间的权限")
  expect(database.from).toHaveBeenCalledWith("organization_members")
  expect(database.eq).toHaveBeenCalledWith("user_id", "reader")
  expect(database.neq).toHaveBeenCalledWith("role", "reader")
  expect(database.eq).toHaveBeenCalledWith("profiles.status", "active")
  expect(screen.queryByText("后台内容")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "退出登录" }))
  expect(await screen.findByText("登录页")).toBeVisible()
  expect(signOut).toHaveBeenCalledTimes(1)
})
it("查询异常保留重试入口，不误判为非成员，有效组织成员可进入", async () => {
  database.limit
    .mockResolvedValueOnce({ data: null, error: { message: "timeout" } })
    .mockResolvedValue({ data: [{ organization_id: "org" }], error: null })
  mount()
  fireEvent.click(await screen.findByRole("button", { name: "重试" }))
  expect(await screen.findByText("后台内容")).toBeVisible()
})
it("未配置 Supabase 时不查询成员", () => {
  mount(false)
  expect(screen.getByText("后台内容")).toBeVisible()
  expect(database.from).not.toHaveBeenCalled()
})
