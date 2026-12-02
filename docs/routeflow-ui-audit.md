> **更新（2026-11-29）：** 本文第 1–9 节是改造前的 Phase A 审计，部分路由/字体/桌面
> 判断已被最终实现覆盖。最终交付状态见 `docs/routeflow-ultra-glass.md`，逐页视觉
> 检查见 `docs/routeflow-visual-audit.md`。当前实现：RouteFlow 五栏、霞鹜文楷 display +
> 系统 sans 正文、Ultra Clear 玻璃、桌面 rail + 双列。下文仅保留为审计历史。

# RouteFlow Apple-Inspired Liquid Glass UI 审计

日期：2026-11-29
阶段：Phase A（只审计，未重写业务）

## 1. 运行环境与基线

| 项 | 当前值 |
| --- | --- |
| 本会话代码 | `D:\RouteFlow` |
| 本会话开发地址 | `http://127.0.0.1:5190/` |
| 另一套工作区 | `D:\RouteFlow工作区`，占用 5180，带独立的 launch/login |
| 前端 | React 19 + TypeScript + Vite 8 + Zustand + idb；无 Tailwind 业务组件层 |
| 后端 | FastAPI + Pydantic + httpx；本会话验证后端在 8011 |
| 数据 | IndexedDB 本地优先；设置 localStorage |
| 自动化基线 | 前端 36/36，后端 41/41；生产构建通过 |

**重要：5180 上的应用不是本会话代码。** 如果 UI 验收看到 5180，会看到另一个工作区的
launch/login。所有本轮改动只在 `D:\RouteFlow` 和 5190 上生效。

## 2. 当前页面与路由

| 页面 | 文件 | 当前路由 | 状态 |
| --- | --- | --- | --- |
| Home | `pages/HomePage.tsx` | `/` | V1.1 行程首页；含新增的上传/粘贴/手动快捷行 |
| Map Tab | `pages/MapTabPage.tsx` | `/map` | V1.1 地图 Tab |
| Create Hub | `pages/CreatePage.tsx` | `/new` | V1.1 新建入口 |
| Manual New | `pages/NewTripPage.tsx` | `/new/manual` | 手动新建表单 |
| History | `pages/HistoryPage.tsx` | `/history` | V1.1 历史列表 |
| Settings | `pages/SettingsPage.tsx` | `/settings` | 在 V1.1 Tab 内 |
| Import | `pages/ImportPage.tsx` | `/import` | 文件/文本/图片导入 |
| Review | `pages/ImportConfirmPage.tsx` | `/import/confirm` | 识别确认 |
| Trip | `pages/TripPage.tsx` | `/trip/:tripId` | 路书详情 |
| Edit | `pages/EditTripPage.tsx` | `/trip/:tripId/edit` | 行程编辑 |
| Optimize | `pages/OptimizePage.tsx` | `/trip/:tripId/optimize` | 路线优化 |
| Execute | `pages/ExecutionPage.tsx` | `/trip/:tripId/execute` | 旅行执行 |
| Phase 0 | `pages/Phase0Page.tsx` | `/phase0` | 验证页 |
| Explore | `pages/ExplorePage.tsx` | `/` 当前被 Home 占用 | 页面文件存在，未接入 |
| Records | `pages/RecordsPage.tsx` | `/records` 重定向 | 页面文件存在，未接入 |
| Community | `pages/CommunityPage.tsx` | `/community` 重定向 | 页面文件存在，未接入 |
| Profile | `pages/ProfilePage.tsx` | `/profile` 重定向 | 页面文件存在，未接入 |

这与 UI 规范假定的 RouteFlow 五栏（探索/旅程/记录/社区/我的）不一致。为了遵守 UI
规范且不删除现有页面，改造时应：

- 恢复 RouteFlow 五栏作为一级导航；
- 保留 V1.1 的 `/map`、`/new`、`/history` 作为次级页面/入口；
- 不删除任何页面、路由、按钮或业务逻辑。

## 3. 组件清单

- 布局/导航：`MainTabsLayout`、`TabBar`、`DesktopSidebar`（当前未渲染）。
- 地图：`TripMap`、`ExploreMap`、`MiniRoute`。
- 导入/确认：`ImportSheet`（当前 Home 已不再渲染）、`AddStopSheet`、`StopEditorSheet`、`PoiMatchSheet`。
- 交互：`BottomSheet`、`ContextMenu`、`MorphSearch`、`TripPreview`、`RecordComposer`。
- 基础：`Icon`。
- 选择器和状态：页面内共同的 `.rf-seg`、`.rf-switch`、`.rf-btn`、`.rf-icon-btn`、`.rf-glass`。
- 业务 hooks：`useDayRoutes`、`useFluidMorph`、`useSettings`。
- 服务：`storage`、`api`、`navigation`、`amap`、`tripTransfer`。

## 4. 样式入口

- `src/index.css`：RouteFlow 温纸/文楷 + 大量页面样式 + 液态按压全局类。
- `src/v11.css`：V1.1 外壳 token、TabBar、侧栏（已不使用）、Create/History/Map 样式。
- `src/travel.css`：RouteFlow Explore/Records/Profile/Community 的旧样式，当前未导入。
- `src/import.css`、`execution.css`、`optimize.css`：流程页样式。
- `public/wenkai/wenkai.css`：文楷 Web 字体。
- 这些文件存在明显职责重叠，Phase B 应合并为单一 token/材质入口，页面样式按页面拆分。

## 5. 交互基线

- TabBar 当前使用 `navigate(path, { viewTransition: true, flushSync: true })`。
  - 用户报告的“新建第一次消失、第二次才进入”优先怀疑 View Transition 在真实移动
    Chrome 下的生命周期；这不涉及业务。
  - 修复方向：一级 Tab 不使用 `viewTransition/flushSync`，使用稳定的一次性 navigate
    和轻量 CSS 过渡；不改目标路由。
- Home 当前有“上传攻略 / 粘贴文本 / 手动新建”快捷行；用户明确要求删除这类
  首页行程手动创建入口。现有导入/新建路由和业务保留，入口回到既有 FAB/ImportSheet
  或其余已有入口。
- Explore 的地点搜索、定位、底部摘要、地图 Marker 点击逻辑在 `ExplorePage.tsx` 中
  已存在；恢复路由即可复用，不重写业务。
- 迁移/导入/POI/路线/优化/执行/设置的状态和 API 均与 UI 解耦；UI 改造不应触碰
  `services/`、`features/`、后端或 IndexedDB schema。

## 6. 当前与 Apple-inspired 规范的差距

1. **导航与信息架构**：当前是 V1.1 五栏，不是规范的 RouteFlow 五栏；需要恢复
   Explore/Journeys/Records/Community/Profile 的一级地位。
2. **字体**：规范推荐系统字体，但用户明确禁止黑体；本项目继续采用文楷优先，
   Apple 设备拉丁字符使用 SF Pro，并保持约 0.02em 的克制字距。
3. **小灰字**：V1.1 Home/Create/History/Tab 仍存在 10–12px 灰色说明文字；
   Phase C 将删除无必要 microcopy，保留的次级信息不低于 13px 且不得处于低对比度。
4. **材质层级**：当前 V1.1 的搜索/底部面板/TabBar/内容卡圆角和阴影趋同；
   需要区分 Glass Regular、Glass Clear、Solid Surface 三层。
5. **内容卡片**：Create/History/Profile 的大白卡片偏多；应改用排版、间距和细分隔线。
6. **地图优先**：Map/Create/History 的一级顺序与规范不同；Explore 地图应成为
   RouteFlow 首屏，地图不被浮层挤压。
7. **响应式**：当前宽屏被固定为 430px 手机壳（按用户最近“手机感”反馈）。
   规范的桌面双栏与此冲突；本阶段先保留手机壳，桌面双栏只在 TripPage 等明确
   受益页面后续实验，不破坏手机布局。
8. **截图基线**：早前 RouteFlow 截图保存在 `prototype/rf-shots/`，但当前 V1.1
   页面没有重新截图；视觉验收前需补截图基线。

## 7. 功能基线（不得改变）

- 文件导入 / 图片压缩 / AI 识别 / 解析结果确认。
- POI 搜索、候选排序、地图联动。
- 高德真实路线、方向箭头、失败/未规划状态。
- 行程编辑、拖拽/上下移动、跨日、撤销、自动保存。
- 路线优化和应用。
- 旅行执行、状态转换、进度恢复、高德 URI。
- IndexedDB、JSON/Markdown 导入导出、设置持久化。
- PWA / Service Worker / 离线 app shell。

## 8. 实施顺序

1. **Phase B**：建立统一 token/材质/字体层级，合并 V1.1 与 RouteFlow 样式入口。
2. **Phase C**：恢复 RouteFlow 五栏；修复 Tab 首次点击；删除首页快捷创建行和小灰字；
   统一顶部栏、底部 Tab、按钮、输入框、Sheet、Toast。
3. **Phase D1**：探索地图（最高优先）。
4. **Phase D2**：我的、社区占位。
5. **Phase D3**：路书详情 + 执行；其余流程页统一。
6. **Phase E/F**：响应式、功能回归、截图和测试。

## 9. 需要确认的边界

- 本会话以 `D:\RouteFlow` + 5190 为唯一修改目标；5180 的另一个工作区不会覆盖。
- 恢复 RouteFlow 五栏属于导航/UI 层调整：保留所有现有页面和路由，不删除
  业务功能；新建/导入入口从 V1.1 New Tab 改回既有 Home/FAB/ImportSheet 入口。
- 中文黑体禁令优先于规范中的系统字体建议；不采用 PingFang/雅黑作为主字体。

## 10. 审计后执行进度（2026-11-29）

- Phase B：新增 `tt.css`，集中定义颜色、玻璃 Regular/Clear、实色表面、圆角、阴影和动效 token。
- Phase C：恢复 RouteFlow 五栏；Tab 首次点击改为确定的单次 navigate，移除 View Transition；
  中心记录入口保持原有 `/records` 行为。
- 首页：删除 V1.1 新增的上传/粘贴/手动快捷行；恢复原有 FAB + ImportSheet 创建入口。
- Phase D1/D2：探索、我的、社区、记录、路书详情、旅行执行和 HomePage 完成
  第一轮视觉改造；地图仍使用真实高德服务，社区仍保持“本地版暂未开放”。
- 新增 `tt-pages.css`，将旧 RouteFlow 颜色 token 桥接到 RouteFlow，
  并统一路书、执行和首页的 surface/glass 层级。
- 现有 `/map`、`/new`、`/new/manual`、`/history`、`/settings` 路由保留。
- Phase D3：导入、识别确认、编辑、优化、设置接入统一 token、表单、列表、按钮和状态样式。
- 桌面一级页面：1024px 以上悬浮侧栏，隐藏 TabBar，内容加宽；
- 桌面路书：1024px 以上地图 + 400px 行程列表双栏，移动端仍为底部 Sheet。
- 尚未完成：截图基线、完整键盘走查与 iPhone/Android 真机验收。
