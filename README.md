# RouteFlow

RouteFlow是一款旅行路书应用。导入攻略、截图或思维导图，把想去的地方排成多日行程，出发后用高德地图逐站导航。沿途可以用照片、视频和位置留下记录，也可以在地图上发现别人留在附近的故事。

> 此项目为比赛仅供评委使用查阅的代码，若出现盗取代码等行为将追查到底。

本仓库为竞赛项目展示与评审准备。

## 界面展示

### 旅行记录 · 浅色与深色

同一个记录页，两种主题。按照片、视频或位置筛选，在列表和双列照片墙之间切换。

| 浅色主题 | 深色主题 |
| :---: | :---: |
| <a href="docs/screenshots/records-light.webp"><img src="docs/screenshots/records-light.webp" alt="浅色主题下的记录页与双列照片卡片" width="255"></a> | <a href="docs/screenshots/records-dark.webp"><img src="docs/screenshots/records-dark.webp" alt="深色主题下的记录页与双列照片卡片" width="255"></a> |

### 从新建行程到地图留痕

| 新建行程 | 附近留痕 | 地点详情 |
| :---: | :---: | :---: |
| <a href="docs/screenshots/trip-start-dark.webp"><img src="docs/screenshots/trip-start-dark.webp" alt="深色主题的新建行程页" width="210"></a> | <a href="docs/screenshots/traces-nearby-dark.webp"><img src="docs/screenshots/traces-nearby-dark.webp" alt="深色地图上的附近留痕列表" width="210"></a> | <a href="docs/screenshots/trace-detail-dark.webp"><img src="docs/screenshots/trace-detail-dark.webp" alt="深色主题的地点留痕详情与互动按钮" width="210"></a> |
| 上传攻略、粘贴计划，或选好城市和日期后逐站添加。 | 查看附近有哪些地点留下了记录，以及它们离你多远。 | 打开地点读留言、点赞或评论，也可以留下自己的故事。 |

## 项目状态

当前状态：**RouteFlow Ultra Clear Liquid Glass 已完成**。一级导航为探索 / 旅程 / 记录 / 社区 / 我的；顶部工具栏、地图搜索/定位/信息面板、底部 Tab、桌面 rail 使用超透明玻璃（2–4px blur、低白色填充、边缘反射）。中文标题/地名/分区标签恢复霞鹜文楷 display，正文与控件使用系统无衬线；标题/主要按钮 400、正文 400，系统次要控件不超过 500；不使用 700 粗黑，字距按 Apple 阅读节奏调整。前端 60/60、后端 50/50 测试通过；360–1440px、桌面双栏和 PWA 离线 smoke 全部通过。最终材质说明见 `docs/routeflow-ultra-glass.md`，视觉审查见 `docs/routeflow-visual-audit.md`；本地数据基础见 `docs/routeflow-local-data.md`；Moment 见 `docs/routeflow-moments.md`；旅行回忆见 `docs/routeflow-memories.md`；循游见 `docs/routeflow-journey.md`；收藏见 `docs/routeflow-collections.md`；旅行日志见 `docs/routeflow-journals.md`；AI 作品见 `docs/routeflow-ai-creative.md`；高德互联见 `docs/routeflow-amap-integration.md`。

## 技术栈

- 前端：React 19 + TypeScript + Vite 8 + Zustand + idb
- 后端：FastAPI + Pydantic 2 + httpx
- 地图：高德 JS API 2.0 / Web Service API / URI API
- 存储：IndexedDB 本地优先
- PWA：manifest + production Service Worker + 离线 shell

## 目录

```
RouteFlow/
├── frontend/        React PWA（导入、路书、编辑、优化、执行、设置）
├── backend/         FastAPI（AI 提取、高德代理、POI、路径、优化）
├── docs/            架构、接口、进度、部署与验收
├── fixtures/        测试资料
├── prototype/       设计样张与截图（不是产品代码）
└── scripts/         截图、字体子集和 E2E smoke
```

## 快速开始

### 1. 后端

```bat
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env
```

编辑 `backend/.env`，填写：

- `AMAP_WEB_SERVICE_KEY`：高德 Web 服务 Key（仅服务端）
- `AMAP_SECURITY_JS_CODE`：高德 JS API 安全密钥
- AI 配置：`AI_PROVIDER`、`AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL`；可选 `AI_SUPPORTS_VISION=true` 启用图片识别

启动：

```bat
.venv\Scripts\python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

健康检查：`http://127.0.0.1:8000/api/v1/health`

### 2. 前端

```bat
cd frontend
npm install --registry=https://registry.npmmirror.com
copy .env.example .env.local
```

编辑 `frontend/.env.local`，填写：

- `VITE_AMAP_JS_KEY`：高德 JS API Key（公开信息，配置域名白名单）

启动：

```bat
npm run dev -- --host
```

打开 `http://localhost:5190/`。一级页面：`/` 探索、`/journeys` 旅程、`/records` 记录、`/community` 社区、`/profile` 我的。`/map`、`/new`、`/history`、`/settings` 等现有页面保留为次级路由；高德验证页在 `/phase0`。

### 3. 手机访问

- 后端使用 `--host 0.0.0.0`，前端使用 `npm run dev -- --host`
- 手机与电脑在同一 Wi-Fi，打开 `http://<电脑局域网 IP>:5180/`
- 如果高德 JS Key 配置了域名白名单，需要放行该访问地址
- PWA 安装和 Service Worker 需要 HTTPS（`localhost` 例外）

生产部署、Nginx SPA 回退和代理配置见 [`docs/deployment.md`](docs/deployment.md)。

## 测试

```bat
cd frontend
npm run typecheck
npm test
npm run build

cd ..\backend
.venv\Scripts\python -m pytest
```

当前结果：前端 60 个测试通过，后端 50 个测试通过，类型检查和生产构建通过。真实高德 POI / 步行路线接口已验证。

无头 Chrome 冒烟测试（需要先运行 5180 dev server）：

```bat
node scripts/smoke-e2e.mjs
```

覆盖 360 / 375 / 390 / 412 / 430 / 768 / 1024 / 1440px、RouteFlow 五栏、首次 Tab 点击、探索地图、我的、社区、记录、现有次级页面、路书、编辑日期/上下移动、刷新后撤销、路线区间持久化、执行、滚动恢复和 LAN HTTP 非安全上下文。production preview 的离线回归：

```bat
cd frontend
npm run build
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
```

另一个终端在仓库根目录：

```bat
set RF_BASE=http://127.0.0.1:4173
set RF_OFFLINE=1
node scripts/smoke-e2e.mjs
```

## 环境变量

| 文件 | 变量 | 说明 |
| --- | --- | --- |
| `backend/.env` | `AMAP_WEB_SERVICE_KEY` | 服务端调用，不能出现在前端 |
| `backend/.env` | `AMAP_SECURITY_JS_CODE` | JS API `serviceHost` 代理使用 |
| `frontend/.env.local` | `VITE_AMAP_JS_KEY` | 浏览器可见，视为公开 |
| `backend/.env` | `AI_*` | AI 提取配置；无 Key 时仍可用本地 Markdown 解析 |
| `backend/.env` | `CORS_ALLOWED_ORIGINS` | 生产域名白名单 |
| `backend/.env` | `MAX_FILE_SIZE_MB` / `MAX_UPLOAD_TOTAL_MB` / `MAX_UPLOAD_FILES` | 上传限制，health 接口会下发给前端 |
| `backend/.env` | `RATE_LIMIT_PER_MINUTE` | 每 IP 每分钟业务 API 上限，默认 300 |

`.env` / `.env.local` 已被 `.gitignore` 忽略，不要提交。不要把 Web 服务 Key 或 AI Key 放进 `VITE_` 变量。

## 已实现功能

- Markdown / 文本 / XMind / FreeMind / OPML / 图片导入与地点提取
- 高德 POI 搜索、候选排序、同名地点确认
- 多日路书、真实道路 polyline、缩放自适应方向箭头、失败区间灰色虚线
- 每日统计：已规划区间、停留时间、未规划数量
- 行程编辑：日期修改、拖拽/上下移动、跨日移动、删除 Day、持久撤销、锁定、时间重排
- 路线区间写入 IndexedDB，按起终点和交通方式复用，仅重算失效区间
- 路线优化：距离 / 时间目标、起终点固定、锁定与预约约束
- 执行模式：进度、下一站、标记到达、跳过 / 恢复、高德导航 URI、滚动与进度恢复
- API 限流、AI 数据传输提示、上传限制由后端配置下发
- 历史行程、搜索、重命名、复制、删除、Markdown / JSON 导出
- JSON 导入带 schema 版本迁移；无效条目和未来版本会跳过
- PWA manifest、Service Worker、离线提示、新版本刷新
- Moment：文字/多图、一次性定位、地图选点、Trip/Day/Stop 关联、时间线、详情、删除撤销、本地媒体
- 浅色 / 深色 / 英文、高德地图样式、减少动效
- RouteFlow 移动五栏：探索 / 旅程 / 记录 / 社区 / 我的
- 宽屏使用桌面 rail + 双列首页/路书侧栏；移动端仍为全屏地图、底部 Sheet 与悬浮 Tab
- 地图页：当前旅行、Day 切换、真实高德地图和路线，打开完整路书/编辑
- 新建 / 历史 / 设置保留为次级路由和入口
- 中文标题/地名/分区标签使用霞鹜文楷（400），正文与控件使用系统无衬线；不使用 700 粗黑，使用克制的 Apple 字距
- 测试样例仅在显式 `?demo=1` 时载入，不作为正式用户数据默认展示

## 阶段状态

| 阶段 | 状态 |
| --- | --- |
| Phase 0 关键技术验证 | 地图 / POI / 四种路径真实 Key 已验证；Android 真机待验收 |
| Phase 1 项目基础架构 | 已实现并通过测试 |
| Phase 2 基础手动路书 | 已实现 |
| Phase 3 Markdown / 文本识别 | 已实现并通过测试 |
| Phase 4 图片 / 思维导图识别 | 已实现；图片需要视觉模型 |
| Phase 5 完整行程编辑 | 已实现 |
| Phase 6 智能路线优化 | 已实现并通过测试 |
| Phase 7 旅行执行模式 | 已实现；Android 原生导航待验收 |
| Phase 8 历史行程 / PWA | 已实现；桌面离线回归通过 |
| Phase 9 完整测试与交付 | 自动化通过；Android 真机人工项待验收 |
| RouteFlow UI | Ultra Clear Liquid Glass 全站视觉收口完成；真机人工项待验收 |
| 本地数据基础（03） | IndexedDB v5、本地身份、偏好、草稿、会话、revision 队列、迁移、运行中冲突提示、完整备份与清理已落地 |
| Moment（05） | 快速文字/照片记录、地点、行程关联、时间线/详情/编辑/删除撤销、本地媒体与 JSON 备份已落地 |
| 地点/旅程收藏（08） | 统一 folders、默认目录、收藏首页/详情/搜索/时间轴/地图、FolderPicker、批量移动、排序、删除迁移、备份已落地；SavedPlace 可选书签待后续 |
| 旅行回忆（06） | 时间轴、照片墙、回忆地图、合集、搜索/筛选/统计已落地；合集备份和高级管理待后续 |
| 循游（07） | 前台开始/暂停/继续/结束、真实定位采样、轨迹地图、恢复与历史列表、轨迹点击时间查询、邻近照片抽屉、软删除已落地；静止自动结束/备份待后续 |
| 旅行日志（09） | 从已结束 Journey + 独立 Moment 生成、时间轴/地图/预览、照片封面、自动保存、复制/删除、文字/Markdown/JSON 导出、备份已落地；媒体 ZIP/图片导出待后续 |
| AI 攻略与封面（10） | 最小化素材 DTO、后端结构化攻略、引用校验、编辑/复制/Markdown、本地真实轨迹 SVG/PNG 坐标封面已落地；作品版本库/备份待后续 |
| 留痕（Trace Phase 1） | 空间节点、附近检索、地图标记、发布额度/冷却、点赞/遇见/有帮助、40 字评论已落地；账号、审核、图片、聚合、通知与真机待完成 |
| 高德互联（11） | 四模式逐站 URI、显式起点/H5、执行检查点与返回恢复已收口；MCP 专属地图/城市路书因缺真实工具契约与真机证据保持关闭 |

## 已知限制

- 高德瓦片和 API 不缓存，离线时地图底图会空白；本地行程和执行页可查看。
- Ultra Clear 视觉层已完成探索、旅程、我的、社区、记录、路书、执行、首页与全局导航；导入、确认、编辑、优化、设置已接入统一 RouteFlow token、系统排版和 surface 规范。
- 宽屏使用桌面 rail + 双列首页/路书侧栏；移动端保持全屏地图、底部 Sheet 与悬浮 Tab。
- 地图尚无手动选点、独立景点详情卡；当前位置和记录位置需要 HTTPS/localhost。
- POI 搜索以关键词+城市为主，地点类型/地址约束和景区入口没有单独流程。
- 路线优化未接入可靠开放时间；混合交通方式按整趟行程单一方式计算。
- iPhone Safari/PWA、Android Chrome/PWA 的高德唤起、定位、朝向、文件选择必须真机验证，不能用模拟结果替代。
- 无障碍焦点管理、键盘完整路径、文字缩放到 200% 的完整检查仍在继续。
- 本地数据：冲突处理没有字段级合并；备份为 JSON+Base64 而非 ZIP；分项空间清理和真机媒体压力测试仍待后续。
- Moment：真实相机/相册、PWA 媒体持久化、ZIP 备份和地图 Marker 仍需真机与后续实现。
- 旅行回忆：合集备份、批量管理、日期跳转和照片大图浏览待后续。
- 循游：静止提醒/自动结束、轨迹时间查询、Moment 关联、文件夹管理、备份、跨标签租约和真实设备定位均待后续；Web 前台记录不承诺锁屏持续采样。
- 旅行日志：媒体 ZIP/图片导出、轨迹时间查询联动、大数据分页与真机剪贴板/下载待后续；SavedPlace 计划地点书签未启用。
- 04《智能行程规划》：正确文件已收到并完成代码审计；导入/识别/POI/真实路线/编辑/优化主链已存在，本轮补手动地图选点、来源标签、重复地点保留、路线失效收窄和每日不完整统计。非驾车真实成本矩阵、预约时间约束、确认页完整编辑、保存失败保留等仍待处理，详见 `docs/routeflow-planning.md`。
- 限流为单进程内存实现，多 worker 部署需要共享存储限流。
- 路线优化受高德配额限制；批量矩阵优先使用 `v3/distance`。
- 语言切换覆盖界面文案；地点名、备注和用户输入保持原文。
- 需求文档 2.1 / 2.2 / 6.2 / 7.1 仍为空章节，需另行补齐。
