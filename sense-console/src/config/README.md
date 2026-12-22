# 导航配置

`navigation.json` 是 Console 菜单的唯一数据源。

- `modules` 对应最左侧 AppRail 一级模块。
- `modules[].groups` 是 AppSider 内不占路由、不可点击的展示分组。分组没有图标，每组都写一个简短的 `label`（只有一组的模块也写），界面上显示为 12px 浅色标题，与菜单项保持同一左对齐基准，组与组之间通过留白分隔（不用分割线和额外缩进）。分组标题不得与模块名重复。
- `modules[].groups[].items` 对应当前模块 AppSider 页面入口。
- 分组只用于归类，不可折叠，也不计为可导航菜单层级；不要增加 `children`。
- `defaultPath` 是点击一级模块后进入的默认页面，必须指向该模块已有的二级菜单路径。
- `auxiliaryRoutes` 用于账号信息、详情或编辑等不显示在菜单里的页面，只声明它归属哪个一级模块。

- 一级模块与菜单项的图标全局不重复（`navigation.test.ts` 检查）；可用图标见 `navigation.ts` 的 `iconMap`，新图标先加到那里。

JSON 只负责导航展示与选中状态。新增全新页面时，还需要在 `src/App.tsx` 注册对应 React Router 路由。
