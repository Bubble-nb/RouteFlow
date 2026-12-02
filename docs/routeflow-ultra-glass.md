# RouteFlow — Ultra Clear Liquid Glass 实施记录

日期：2026-11-29
范围：只改 UI、CSS、视觉组件与前端布局；路由、API、IndexedDB、状态转换和业务行为未改。

## 1. 最终视觉方向

Ultra Clear Liquid Glass：**低填充、2–4px 光学模糊、清晰背景透射、精细边缘反射、轻量悬浮**。

- 功能性图层使用玻璃：底部 Tab、地图搜索/定位/信息面板、顶部地图工具条、桌面侧栏、悬浮操作。
- 内容层继续使用实色：旅行卡、个人统计、社区卡、设置卡、路书行程列表，避免把所有内容都做成玻璃。
- 地图仍是 Explore 的第一视觉主体；玻璃后面的道路、标签和标记保持可见。
- 中文标题、地名、分区/设置标签、主要按钮与 Tab 标签恢复霞鹜文楷 400；正文、英文品牌、
数字和系统控件使用系统无衬线。页面不再使用 700 粗黑标题。
- 字距：WenKai 标题约 0.015em，正文系统 sans 0.01em，英文品牌 0.06em，
Tab 标签 0.01em。
- 微文案清理：移除 Explore 的「11 个已收藏地点…」说明、Settings 的说明性小字、
  Community 副标题/状态 chip、Profile 装饰签名；Home 日期与卡片底部数据、Profile
  统计标签、Settings 值、Community 正文改为正常对比度。
- 记录空状态「一张照片、一句话，都会成为以后回来的路。」改为文楷 400、正常
  对比度，不落入系统黑体，也不再是灰色小字。
  地图署名保留为合规文字，不再使用高德黑色图形角标；这是唯一保留的小号地图归属文字。

## 2. 新增与修改的 UI 文件

### 新增

- `frontend/src/ultra-glass.css` — 最终材质层、三套玻璃、边缘反射、地图
  attribution、暗色适配、降级与 reduced-motion 处理。
- `scripts/screenshot-tt.mjs` 增加 `RF_THEME=dark` 与 `RF_ONLY=...`，用于浅色/暗色与单页截图。

### 修改

- `frontend/src/main.tsx` — 最后加载 `ultra-glass.css`。
- `frontend/src/components/TabBar.tsx` — Tab 容器使用 `liquid-glass-clear`；功能与路由不变。
- `frontend/src/components/DesktopRail.tsx` — 桌面侧栏使用 `liquid-glass-clear`；功能不变。
- `frontend/src/pages/ExplorePage.tsx` — 搜索/定位/信息面板接入 Light/Clear 玻璃，
  使用可复用的 `MapAttribution`。
- `frontend/src/components/MapAttribution.tsx`（新增）— 所有地图页统一的低调文字署名
  「地图数据 © 高德地图」；移除高德黑色图形角标（按用户要求）。
- `frontend/src/components/TripMap.tsx` — 路书 / 地图 Tab 的 TripMap 统一署名。
- `frontend/src/pages/HomePage.tsx` — 悬浮操作使用 `liquid-glass-interactive`。
- `frontend/src/pages/SettingsPage.tsx` — 界面字体说明恢复「霞鹜文楷 / 系统」，统一 RouteFlow 品牌。
- `frontend/src/index.css` — 全局字体栈：WenKai display + 系统 UI sans 正文；基础字距 0.01em。
- `frontend/index.html` — 恢复 `/wenkai/wenkai.css` 字体子集加载。
- `frontend/src/tt-type.css` — 标题/分区/地名 WenKai 400、主要按钮 WenKai 400、
  正文/系统元数据使用 sans；Tab 标签使用文楷；不使用 700 粗黑。
- `frontend/src/tt.css`、`frontend/src/tt-pages.css`、`frontend/src/tt-flows.css` —
  品牌字距、暗色主按钮、Tab、品牌字标、记录空状态文楷和页面细节随新材质调整。
- `frontend/src/pages/CreatePage.tsx`、`ExecutionPage.tsx`、`ImportPage.tsx`、
  `NewTripPage.tsx`、`OptimizePage.tsx` — 顶栏品牌统一为 RouteFlow；无业务改动。
- `frontend/src/lib/i18n.ts` — 补充地图署名英文翻译。
- `frontend/index.html`、`frontend/public/manifest.webmanifest` — 安装名称/标题统一为
  RouteFlow；内部 RouteFlow DB schema、导入导出格式和 AMap `src` 保留，避免破坏兼容。
- `frontend/public/sw.js` — 缓存版本 `routeflow-v26`。

## 3. 可复用玻璃组件

| 组件/类 | 用途 | 关键参数 |
| --- | --- | --- |
| `.liquid-glass-clear` | Tab、定位、侧栏、小悬浮控件 | fill 0.075→0.018→0.055；border 0.42/0.57；blur 2px；saturate 1.18 |
| `.liquid-glass-light` | 搜索、地图信息面板 | fill 0.14→0.04（搜索 0.16）；border 0.48；blur 4px |
| `.liquid-glass-interactive` | 悬浮操作/可点击玻璃 | fill 0.15→0.045；blur 3px；200ms pressed scale |
| `.rf-glass`（更新） | 兼容旧组件的 Light Glass | 低填充 + blur 4px + 旧 pointer 高光弱化 |
| `.rf-tabbar` | 五栏底部导航 | 独立 Glass Clear；五入口顺序保持不变；中间记录入口为玻璃盘，不是蓝色实心球 |

边缘反射由 `.liquid-glass-*::before` 的 115° 斜向高光和 `::after` 的顶部 1px 细线完成；
不使用白色厚描边、霓虹或大面积白色发光。

## 4. Design Tokens（核心）

```css
:root {
  --ug-clear-a: rgba(255,255,255,.075);
  --ug-clear-b: rgba(255,255,255,.018);
  --ug-clear-c: rgba(255,255,255,.055);
  --ug-clear-border: rgba(255,255,255,.42);
  --ug-clear-border-strong: rgba(255,255,255,.57);
  --ug-clear-top: rgba(255,255,255,.68);
  --ug-clear-bottom: rgba(28,54,75,.055);
  --ug-clear-shadow: 0 5px 16px rgba(25,49,68,.065);
  --ug-clear-blur: blur(2px) saturate(1.18);

  --ug-light-a: rgba(255,255,255,.14);
  --ug-light-b: rgba(255,255,255,.04);
  --ug-light-border: rgba(255,255,255,.48);
  --ug-light-blur: blur(4px) saturate(1.2);

  --ug-interactive-a: rgba(255,255,255,.15);
  --ug-interactive-b: rgba(255,255,255,.045);
  --ug-interactive-border: rgba(255,255,255,.54);
  --ug-interactive-blur: blur(3px) saturate(1.2);
}
```

暗色主题使用 `rgba(255,255,255,.055/.012/.035)` 级别的 Clear 填充、更低白色边框与
黑色阴影；主按钮仍为品牌蓝 `#3478F6` + 白字，避免旧主题的灰蓝褪色。

## 5. 截图

最终浅色（390 / 1440）：

- `prototype/routeflow-ui-ultra/01-explore-390.png`
- `prototype/routeflow-ui-ultra/02-journeys-390.png`
- `prototype/routeflow-ui-ultra/03-records-390.png`
- `prototype/routeflow-ui-ultra/04-community-390.png`
- `prototype/routeflow-ui-ultra/05-profile-390.png`
- `prototype/routeflow-ui-ultra/06-trip-390.png`
- `prototype/routeflow-ui-ultra/07-execute-390.png`
- `prototype/routeflow-ui-ultra/08-import-390.png`
- `prototype/routeflow-ui-ultra/09-settings-390.png`
- `prototype/routeflow-ui-ultra/10-explore-1440.png`
- `prototype/routeflow-ui-ultra/11-journeys-1440.png`
- `prototype/routeflow-ui-ultra/12-profile-1440.png`
- `prototype/routeflow-ui-ultra/13-trip-1440.png`
- `prototype/routeflow-ui-ultra/14-community-1440.png`
- `prototype/routeflow-ui-ultra/19-map-390.png`
- `prototype/routeflow-ui-ultra/20-map-1440.png`（次级 /map 全宽地图 + 右下玻璃面板）

暗色（390）：

- `prototype/routeflow-ui-ultra-dark/01-explore-390.png`
- `prototype/routeflow-ui-ultra-dark/02-journeys-390.png`
- `prototype/routeflow-ui-ultra-dark/05-profile-390.png`
- `prototype/routeflow-ui-ultra-dark/06-trip-390.png`
- `prototype/routeflow-ui-ultra-dark/07-execute-390.png`
- `prototype/routeflow-ui-ultra-dark/09-settings-390.png`

底部导航与前后对比：

- `15-tabbar-before-390.png` / `15-tabbar-after-390.png`
- `16-explore-before-after-390.png`
- `17-tabbar-before-after-390.png`
- `18-tabbar-map-detail-390.png`

## 6. 功能未受影响检查

- `npx tsc --noEmit`：通过。
- 前端单测：36/36 通过。
- 后端 pytest：41/41 通过。
- 生产构建：通过；仅保留原有 542 kB bundle 体积提示。
- 开发 smoke（5190）：25 项全部 PASS，含五栏导航首击、焦点陷阱、Back/Escape、
  地图、导入、优化、路书、编辑撤销、路线持久化、执行滚动恢复。
- 生产离线 smoke（4173，`RF_OFFLINE=1`）：26 项全部 PASS，含离线 app shell、
  IndexedDB 行程与执行页恢复。
- 视口检查：360 / 375 / 390 / 412 / 430 / 768 / 1024 / 1440 均通过自动化布局检查。

## 7. 未完成的视觉与真机事项

- iPhone Safari standalone PWA、Android Chrome 真机与安装后表现仍需人工验收。
- 高德原生 URI 唤起、原生定位/朝向为 `MANUAL_TEST_REQUIRED`，本轮未改其逻辑。
- 按用户要求移除了所有地图页的高德图形角标，改为文字署名；如用于正式商用发布，
  应再核对高德地图授权条款中的 logo 展示要求。
- 底部路书 Sheet 是有大量文字的内容层，保持接近实色的可读表面；没有做成全透明玻璃。
- AMap 地图内部自带的缩放/图层控件仍保留供应商样式。
- 未做 Apple 官方 HIG 页面的逐像素抓取对照：该网络环境对 Apple Developer 页面访问受限，
  本报告未声称完成该对照。
