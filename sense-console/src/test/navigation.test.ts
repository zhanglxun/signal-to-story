import { describe, expect, it } from "vitest"

import { CONSOLE_VERSION, hasNavigationIcon, navigationConfig, resolveNavigation } from "@/config/navigation"

describe("console navigation", () => {
  it("keeps the JSON menu at two levels with unique ids and paths", () => {
    const moduleIds = navigationConfig.modules.map((module) => module.id)
    const groups = navigationConfig.modules.flatMap((module) => module.groups)
    const items = groups.flatMap((group) => group.items)

    expect(new Set(moduleIds).size).toBe(moduleIds.length)
    expect(new Set(groups.map((group) => group.id)).size).toBe(groups.length)
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
    expect(new Set(items.map((item) => item.path)).size).toBe(items.length)
    expect(items.every((item) => !("children" in item))).toBe(true)
  })

  it("has five modules in order, every icon known and no icon reused", () => {
    expect(navigationConfig.modules.map((m) => m.label)).toEqual(["工作台", "内容", "知识", "视频", "系统"])
    const icons = navigationConfig.modules.flatMap((m) => [m.icon, ...m.groups.flatMap((g) => g.items.map((i) => i.icon))])
    expect(icons.filter((icon) => !hasNavigationIcon(icon))).toEqual([])
    expect(icons.filter((icon, index) => icons.indexOf(icon) !== index)).toEqual([])
  })

  it("gives every group a heading that never repeats its module label", () => {
    for (const module of navigationConfig.modules) {
      for (const group of module.groups) {
        expect(group.label?.trim()).toBeTruthy()
        expect(group.label).not.toBe(module.label)
      }
    }
  })

  it("puts the everyday content pages together and knowledge in its own module", () => {
    expect(resolveNavigation("/intake").activeModule.id).toBe("content")
    expect(resolveNavigation("/content/reviews").activeModule.id).toBe("content")
    expect(resolveNavigation("/analytics").activeModule.id).toBe("content")
    expect(resolveNavigation("/production/flow").activeModule.id).toBe("content")
    expect(resolveNavigation("/content/knowledge").activeModule.id).toBe("knowledge")
    expect(resolveNavigation("/assets").activeModule.id).toBe("knowledge")
    expect(resolveNavigation("/sources/categories").activeModule.id).toBe("content")
    expect(resolveNavigation("/tasks").activeModule.id).toBe("content")
  })

  it.each([
    ["/system/accounts", "accounts"],
    ["/readers/plans", "reader-plans"],
    ["/readers/orders", "reader-orders"],
    ["/readers/codes/", "reader-codes"],
    ["/readers/orders/42", "reader-orders"],
  ])("matches only the longest reader menu path for %s", (path, id) => {
    const { activeModule, activeItem } = resolveNavigation(path)
    expect(activeModule.id).toBe("system")
    expect(activeItem?.id).toBe(id)
    expect(resolveNavigation("/readers/plans-old").activeItem).toBeUndefined()
    expect(resolveNavigation("/readership").activeItem).toBeUndefined()
  })

  it("inherits the parent menu for detail routes", () => {
    expect(resolveNavigation("/assets/42").activeItem?.id).toBe("assets")
    expect(resolveNavigation("/work-items/item-1").activeItem?.id).toBe("work-items")
    expect(resolveNavigation("/tasks/task-1").activeItem?.id).toBe("tasks")
    expect(resolveNavigation("/video/scripts/story-du-kou").activeItem?.id).toBe("scripts")
    expect(resolveNavigation("/intake/prompts").activeItem?.id).toBe("prompt-examples")
  })

  it("assigns account settings to the system module without adding a menu item", () => {
    const resolved = resolveNavigation("/account")
    expect(resolved.activeModule.id).toBe("system")
    expect(resolved.activeItem).toBeUndefined()
  })

  it("exposes the console version for the AppRail footer badge", () => {
    expect(CONSOLE_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it("normalizes trailing slashes and resolves legacy/auxiliary routes consistently", () => {
    expect(resolveNavigation("/work-items/item-1/").activeModule.id).toBe("content")
    expect(resolveNavigation("/work-items/item-1/").activeItem?.id).toBe("work-items")
    expect(resolveNavigation("/intake/prompts/").activeModule.id).toBe("knowledge")
    expect(resolveNavigation("/intake/prompts/").activeItem?.id).toBe("prompt-examples")
    expect(resolveNavigation("/content/projects/p-1").activeModule.id).toBe("content")
    expect(resolveNavigation("/topics/t-1").activeModule.id).toBe("content")
  })
})
