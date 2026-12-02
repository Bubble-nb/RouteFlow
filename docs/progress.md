# 开发进度

最后更新：2026-11-29

## 当前阶段

- Phase 0：真实 Key 已验证；地图 / POI / 四种路径通过；等待 Android 真机 URI / 定位 / 朝向验收（`MANUAL_TEST_REQUIRED`）。
- Phase 1：基础架构已实现，自动化测试通过（`TESTED`）。
- Phase 2：**首页 / 路书 + 手动新建 / 添加地点 / 添加日期 / 自动保存已落地**。
- Phase 3：**文本 / Markdown 导入、AI 适配器、结构化校验、确认页、
  批量高德 POI 匹配、生成真实路书已落地**；DeepSeek 文本 AI 已启用。
- Phase 4：**图片 / XMind JSON+XML / FreeMind / OPML 导入、图片压缩、
  多模态 AI 适配器、多来源合并与冲突提示已落地**；当前 DeepSeek 为文本模型，图片提示需视觉模型。
- Phase 6：**真实道路矩阵 / 最近邻 + 2-opt / 固定起终点 / 锁定与预约约束 /
  前后对比 / 应用或保留原始路线已落地**。
- Phase 5：**编辑页已落地**（整块拖拽排序 + FLIP 动效 / 删除 / 跨日 /
  时间 / 停留 / 交通 / 锁定 / 备注 / 撤销 / 区间失效 / 更换地点）。
- 产品壳层：**设置页 / 浅色·深色·跟随系统 / 中文·English / 地图样式 / 减少动效 /
  行程级出行方式 / 地图功能菜单 / 数据导入导出 / 关于** 已落地。
- RouteFlow Apple-inspired UI 第一轮：恢复探索 / 旅程 / 记录 / 社区 / 我的五栏，
  探索地图、我的、社区、记录完成第一轮视觉改造；首页移除新增手动创建行；
  一级 Tab 去除 View Transition，首次点击即导航。
- 当前阶段已完成：Ultra Clear 全站视觉收口；仅剩 iPhone/Android 真机、PWA standalone、高德 URI/定位/朝向与 Apple HIG 对照等非阻断项。

## 留痕系统 Phase 1 原型（2026-11-29）

- 社区一级 Tab 改为“留痕”；社区页替换为真实高德地图 + 附近空间节点。
- 后端 SQLite trace_nodes/traces/reactions/comments/credits；
  创建、额度、同节点一人一痕、5 分钟冷却、50m 当日限制、互动和 40 字评论。
- 当前位置发布、逆地理编码地点名、节点 Bottom Sheet。
- 无账号鉴权、审核、图片、聚合、提醒；明确不可公开上线。
- 验证：后端 50/50、前端 60/60、构建、开发/离线 smoke。
- 说明：`docs/routeflow-trace.md`。

## 10 AI 攻略/封面 + 11 高德互联（2026-11-29）

- 10 后端：`/generation/guide` Pydantic 严格输入、AI 结构化输出、factRef 校验、
  有限修复；前端日志“创作旅行作品”面板只发送可见文字/日期/地点名，需用户勾选确认；
  攻略可编辑、复制、Markdown；本地真实轨迹 SVG 封面（暖象牙/海雾/夜间墨、
  多比例、图例、SVG/PNG），不绘虚构道路。
- 11：官方 URI 移除未验证 `coordinate`，支持显式起点/H5/桌面起点门控；
  能力报告默认关闭 MCP 专属地图，`/amap/personal-map` 返回 CAPABILITY_DISABLED。
- 已补：IndexedDB v10 creative_works/creative_versions、作品读取/保存、SHA-256 指纹/stale、
  按日发送与取消、工作区备份 v5；数据库 v10 自修复缺失核心 store。
- 未完成：10 版本历史 UI/连续防抖/真机；11 MCP 真实工具契约、
  导出记录、专属地图 UI 与双端 App 验证。详见两份 docs。
- 验证：前端 60/60、后端 49/49、生产构建、开发/离线 smoke 通过；
  creative 创作面板入口已加入 smoke；真实 DeepSeek 攻略接口冒烟返回 200；
  创作支持按日发送筛选与取消。IndexedDB v10 增加 creative store 并内置核心 store 自修复，
  解决旧工作区缺失对象仓库导致的 transaction 错误。

## 04 智能行程规划补充文件审计（2026-11-29）

- 收到真实 04（73,755 bytes，MD5 `6dee9257f2900387defddfbe9a62f95d`），不是 03 副本。
- 现有导入/识别/POI/四模式真实路线/编辑/优化主链与 04 大部分一致。
- 本轮补齐：手动地图选点（POI 与新增/替换地点）、确认页信息来源标签、
  同日同名地点不再自动删除（后端测试更新）、编辑保存只失效实际受影响路线、
  每日统计增加已确认/已规划段数/停留时间与“路线不完整”标记。
- 优化补齐：按交通方式建立真实道路成本（驾车批量 + 缺失对真实补齐；
  步行/骑行/公交逐对真实 direction，并发 3）；矩阵不完整不再用直线代替，
  直接返回不可行并保留原顺序；新增 `/api/v1/optimization/route` 别名。
- 约束补齐：明确到达时间窗按真实耗时/停留检查；不可行保留原顺序。
  确认页新增名称/地址/到达/停留/交通/日期归属/顺序/必去备选/备注编辑；
  地点编辑关闭即提交，保存失败保留当前 Trip 并支持点击重试。
- 再补：确认页未分配地点可归入某一天；公交子区间保存/显示；routing 返回
  calculatedAt；Coordinate 强制 GCJ-02 与范围校验；`/optimization/route` 别名。
- 未完成（不可宣称 04 全部通过）：`departureTime`、识别前草稿持久化、
  连续输入防抖自动保存、逐文件部分成功、API 错误码/TransportPolicy 契约。
  详见 `docs/routeflow-planning.md`。
- 验证：后端 44/44、前端 56/56、TS/生产构建 PASS、开发 smoke 30 项、
  生产离线 smoke 31 项通过；真实 Key 步行两站优化已冒烟（matrixSource=road，974m/779s）。
  手动地图选点与来源标签尚无专门自动化用例。

## 08 收藏 + 09 旅行日志（2026-11-29）

- 08：IndexedDB v8 统一 folders；默认收藏/默认旅程；旧目录与 Moment 迁移；
  `/collections` 首页/文件夹详情/搜索/时间轴/地图/批量移动/上下排序；
  Moment Composer 与 Journey 结束摘要接入 FolderPicker；最近目录按类型独立；
  删除自定义目录迁默认目录；工作区备份版本 4 包含 folders。
- 09：IndexedDB v9 四张日志表；从 ended Journey + 独立 Moment 去重生成草稿；
  时间轴/Moment 照片说明/独立文字块/可见性/排序/封面；真实分段轨迹地图与统计；
  防抖自动保存与 revision 冲突；复制/删除/纯文字/Markdown/JSON 导出；备份扩展。
- 修复页面视觉：去掉日志浮层遮挡、封面按钮状态、日期范围重复年份；
  收藏卡改为品牌色文件图标。
- 验证：前端 56/56、后端 41/41、TS/生产构建 PASS、开发 smoke 30 项、
  生产离线 smoke 31 项 PASS；360–1440px 与暗色日志截图完成。
- 说明：`docs/routeflow-collections.md`、`docs/routeflow-journals.md`。
- 剩余：SavedPlace 可选书签、日志媒体 ZIP/图片导出、真机与日志大图压力测试。

## 06 旅行回忆 + 07 循游（2026-11-29）

- 06：IndexedDB v6 合集表；`/memories` 时间轴/照片墙/回忆地图/合集/搜索筛选统计；
  合集批量加入、Moment 删除清理关系；Records 空状态句使用 Ma Shan Zheng 手写字体子集。
- 07：IndexedDB v7 journeys/track_points/track_segments/gaps/journey_moments/
  checkpoints/folders；前台 watchPosition 开始/暂停/继续/结束、质量过滤、原始 WGS84
  与显示 GCJ-02、轨迹地图、中断恢复、默认档案夹和过去旅程列表。
- 补：循游软删除、轨迹点击时间查询（插值明确标注范围）、附近照片抽屉、Moment 记录入口；
  记录面板关闭改为下滑返回 + 页面渐显；记录空状态句逐字手写动画。
- 验证：前端 47/47、构建、开发 smoke 28、离线 smoke 29 PASS。
- 说明：`docs/routeflow-memories.md`、`docs/routeflow-journey.md`。
- 07 已补：循游中“记录此刻”复用 05 Moment，并写入 journey_moments 关联。
- 06 已补：合集重命名/删除/手动封面、日期快速跳转。
- 06 已补：合集备份、照片大图浏览。07 已补：静止提醒/自动结束（简化）、
  Journey/track 备份；完整文件夹管理、批量管理、多次经过完整列表/gap、跨标签租约与真机定位仍未完成。04 仍需正确文件。

## 03 收口 + 05 Moment（2026-11-29）

- 03 收口：BroadcastChannel + 编辑页远端冲突提示、完整工作区备份（trips/preferences/
  Moment/媒体 Base64）、未完成导入提示、上次备份/清空数据/数据库重试、清空本地数据。
- 05 Moment：IndexedDB v5（moments/momentMedia/momentMediaBlobs）、快速文字/多图记录、
  一次性定位、地图选点、Trip/Day/Stop 关联、自动草稿、时间线、详情、编辑、删除撤销；
  Home/Trip/Execution/Records 入口；旧 journal 复制迁移；JSON 完整备份包含媒体。
- 验证：前端 44/44、构建、开发 smoke 26、离线 smoke 27 PASS。
- 说明：`docs/routeflow-moments.md`、`docs/routeflow-local-data.md`。
- 04 文件仍是 03 的副本（MD5 相同），需用户重新发送正确 04。

## 本地数据基础 03（2026-11-29）

- IndexedDB 升至 v4：新增 local_users、user_preferences、trip_drafts、edit_history、
  app_sessions、app_metadata、temporary_assets；v3 Trip 自动包装为 StoredTrip，不丢旧数据。
- 新增 repositories / 本地身份 / 偏好对账 / 保存队列 / revision / 会话恢复 / 草稿持久化 /
  保存前 Schema 与关系校验；启动时回收残留 loading 路线。
- 设置页增加本地工作空间、存储空间和数据库异常状态。
- 验证：前端 41/41、构建、开发 smoke 25、离线 smoke 26 全部通过。
- 说明：`docs/routeflow-local-data.md`。规范文件当前收到版本在 20.6 处截断；
  冲突提示 UI、完整整包备份、草稿提示和空间清理待后续。

## Ultra Clear Liquid Glass 最终视觉层（2026-11-29）

- 新增 `frontend/src/ultra-glass.css`：Ultra Clear / Light / Interactive 三套材质，
  2–4px 低模糊、低白色填充、边缘反射、顶部 1px 高光、暗色与 reduced-motion 适配。
- 底部五栏、移动地图搜索/定位/信息面板、路书顶部工具条与 Day 胶囊、桌面 rail
  接入透明玻璃；中间“记录”改为轻玻璃盘，不再是蓝色实心球。
- 中文标题、地名、分区标签、设置行、主要按钮与 Tab 标签恢复霞鹜文楷 400；
  正文/英文品牌/数字使用系统无衬线；不使用 700 粗黑标题。字距：标题 0.015em、
  正文 0.01em、品牌 0.06em。
- 新增 `MapAttribution`；Explore / 路书 / 地图 Tab 按用户要求移除高德黑色图形角标，
  改为低调文字署名「地图数据 © 高德地图」。
- 清除小灰字：移除 Explore 已收藏地点说明、Settings 解释性说明/JSON helper/
  IndexedDB note、Community 副标题与状态 chip、Profile 装饰签名；日期、卡片
  数据、Profile 统计标签、Settings 值与 Community 正文改为正常对比度；
  记录空状态「一张照片、一句话…」改为文楷正常对比度。
- 首页桌面改为双列，路书保持地图 + 400px 侧栏，Explore 桌面全宽地图；移动端保留
  全屏地图、底部 Sheet 与悬浮 Tab。次级 `/map` 也统一为 Clear/Light Glass，桌面为
  全宽地图 + 右下 380px 面板。
- 截图：`prototype/routeflow-ui-ultra/`、`routeflow-ui-ultra-dark/`；
  实施说明：`docs/routeflow-ultra-glass.md`；视觉审查：`docs/routeflow-visual-audit.md`。
- 验证：TS PASS、前端 41/41、后端 41/41、生产构建 PASS、开发 smoke 25 PASS、
  生产离线 smoke 26 PASS；360–1440px 布局检查通过。
- 未完成：iPhone/Android 真机与 PWA standalone、高德 URI/定位/朝向人工验收。

## 已完成

### 调研与设计

- 通读 `docs/requirements.md`（2387 行），标出空章节与风险。
- 高德官方接口核对：
  - URI：`mode=car|bus|walk|ride`；`callnative` 仅移动端；微信/QQ 内置浏览器不可唤起；
    `coordinate` 为公共参数，默认 GCJ-02。
  - JS API 2.0：`serviceHost` 代理 `/_AMapService`，转发 `restapi` 并追加 `jscode`。
  - Web Service：步行/驾车/公交 v3；骑行 v4（`data.paths`）；公交必须 `city`。
  - `v3/distance` 一次最多 100 个起点，Phase 6 优化矩阵使用。
- 设计方向“纸上路书”已确认；样张与截图在 `prototype/`；设计文档
  `docs/design-direction.md`。

### 后端（FastAPI）

- 健康检查、统一 envelope、requestId、CORS、异常映射。
- 高德 Web Service 客户端，超时/配额/权限错误映射，不记录 Key。
- `POST /api/v1/poi/search`
- `POST /api/v1/routing/segment`（步行 / 骑行 / 驾车 / 公交，公交要求 `city`）
- `/_AmapService/{path}` JS API 安全代理（白名单前缀）。
- 测试：**35 passed**（含 Phase 3/4/6 解析、API、矩阵/优化与安全）。

### 前端（React + TS + Vite）

- Phase 0 验证页：真实地图、样式切换、POI 搜索、起点/终点、四种路径、URI 入口、
  日志与可复制 JSON 报告。
- 类型：`Trip` / `TripDay` / `Stop` / `RouteSegment` 等与需求文档一致。
- `api.ts`：统一 envelope、`ApiError`、健康/POI/路径。
- `navigation.ts`：高德 URI 构造。
- `storage.ts`：IndexedDB 保存/读取/列表/删除。
- Zustand store、路由、Tailwind 4 token、WenKai 字体。
- 测试：**10 passed**（storage / navigation / POI 匹配）；类型检查、生产构建通过。

### 运行时验证

- 后端 `http://127.0.0.1:8000/api/v1/health` 正常。
- 前端 `http://127.0.0.1:5180/` 200。
- Vite 代理 `/api/v1/health` 正常。
- `/wenkai/wenkai.css` 200。

### Phase 2 产品 UI（2026-11-28）

- 首页：日期 / 品牌 / 行程 / “最近”当前行程卡（Day 标题、进度条、真实坐标缩略路线）/
  “过去”空状态与新建入口 / 导入面板 / 轻微纸纹。
- 路书：真实高德地图（whitesmoke）、数字站点、真实路线 polyline、
  可拖拽三档面板、Day 切换 + 添加日期、真实距离/耗时、列表定位地图。
- 手动新建：`/new`（名称 / 城市 / 出发日期 / 天数），创建后进入路书。
- 路书内“添加地点”：搜索高德真实 POI，加入当天；每次修改自动保存到 IndexedDB。
- 示例行程：西安三日，11 个真实 POI（POI ID + GCJ-02 坐标），来自高德 POI 搜索。
- 路线：步行 / 骑行 / 驾车 / 公交经后端真实规划；完成段灰绿、未完成墨蓝。
- 地图视野按站点中心 + 跨度计算，避免被 polyline 拉远。
- 尚未：旅行执行模式 / 真实导航（Phase 7）。

### Phase 3 文本 / Markdown 识别（2026-11-28）

- 导入入口：首页 `+` → 粘贴文字 / Markdown / TXT 文件；照片和思维导图由 Phase 4 接入。
- 导入页 `/import`：文本域、文件多选（`.md/.markdown/.txt`，单个 ≤20MB、
  总数 ≤10 个、总计 ≤50MB）、城市可选、本地/AI 识别状态提示。
- 后端 `POST /api/v1/extract`（multipart）：
  - 文件安全校验、UTF-8/GB18030 解码、大小/数量/总大小限制。
  - 本地确定性解析：标题、城市、日期、Day/第一天、列表、箭头路线、表格、
    时间、停留、交通词、必去/备选；不生成坐标或 POI ID。
  - `AiExtractionClient`：OpenAI 兼容 / Anthropic 适配器；最多 2 次格式修复；
    失败或未配置 Key 时自动回退本地解析，并带 warning。
  - Pydantic `ExtractPlan` 校验；识别结果含 warnings / conflicts / source / documents。
- 确认页 `/import/confirm`：
  - 可改行程名称（自定义名称）、城市、出发日期、每日日期。
  - 逐站批量搜索高德 POI；唯一精确匹配自动推荐，多候选标 `ambiguous` 并强制人工选择；
    支持改关键词/城市重搜、暂不匹配。
  - 未匹配地点保留在行程中但不参与道路规划；生成前提示未匹配数量。
  - 生成 Trip：真实 POI ID/坐标、停留/交通、sourceDocuments、未分配地点；
    坐标只来自高德。
- 截图：`rf-import.png`、`rf-import-confirm.png`、`rf-import-match.png`、
  `rf-import-trip.png`（从导入生成的三站路书）。
- 验证：后端 **35 passed**；前端 **10 passed**；`tsc --noEmit` 与 `vite build` 通过。
- DeepSeek 官方 Key 已写入后端 `.env`，`aiConfigured=true`；`deepseek-chat` 文本提取
  实测通过（`source=ai`）。`aiVisionConfigured=false`，图片需要视觉模型。
- AI 失败仍回退本地解析；Key 不出现在前端、文档或日志。

### Phase 4 图片 / 思维导图（2026-11-28）

- 导入页支持三种入口：文字 / 文件 / 图片。
  - 文件：Markdown / TXT / XMind / FreeMind (.mm) / OPML。
  - 图片：JPG / PNG / WebP 多选、预览、移除；前端压缩到长边 2000px、
    WebP q0.9，文字截图保持可读；单张 ≤20MB、总 ≤50MB。
- 后端安全解析：
  - XMind ZIP：只读 content.json/content.xml，不落盘；限制条目数、单文件大小、
    总解压大小和压缩比；阻止路径穿越/加密条目。
  - XMind JSON/XML、FreeMind、OPML：保留父子层级、同级顺序、节点备注和日期分支；
    Day/日期分支转为 TripDay，叶子/带时间节点转为 Stop；父级上下文写入备注。
  - XML 拒绝 DOCTYPE / ENTITY 声明；不使用外部实体。
- 多模态 AI：AiExtractionClient 支持 OpenAI 兼容 image_url 与 Anthropic image block；
  文本 + 多张图片可联合识别。当前 DeepSeek 文本模型的图片策略：
  - 只有图片 → `AI_VISION_REQUIRED` 明确提示（不会调用文本模型硬试）；
  - 文字 + 图片 → AI 识别文字，并警告跳过图片；
  - 未配置 AI 时 → 只有图片 `AI_REQUIRED`，文字/思维导图仍本地解析。
- 多来源合并：按 Day 合并，日期/标题/到达时间/停留时间的差异进入 conflicts；
  重复地点保留一条并提示；确认页展示 warnings / conflicts。
- 确认页、批量 POI、生成路书复用 Phase 3，不做 AI 坐标。
- 截图：`rf-import-file.png`、`rf-import-image.png`；文字流程
  `rf-import-confirm.png`、`rf-import-match.png`、`rf-import-trip.png`。
- 验证：后端 **30 passed**（含 XMind JSON/ZIP/XML、FreeMind、OPML、
  ZIP/XML 安全、图片 API、多来源合并）；前端 **10 passed**；构建通过。
- 限制：DeepSeek 文本模型不能识别图片；图片需要设置视觉模型与 `AI_SUPPORTS_VISION=true`。
  图片压缩未做真机大图测试；XMind 多画布会合并并产生冲突提示。

### Phase 6 智能路线优化（2026-11-28）

- 后端 `POST /api/v1/optimize`，只优化单日、最多 15 个地点。
- 成本矩阵：`v3/distance` 逐目的地的真实道路距离/耗时矩阵；缺失单元回退
  haversine 并标记 mixed/approximate。最终对比使用当前交通方式真实路线
  （驾车且矩阵完整时才直接使用矩阵）。
- 算法：最近邻 + 2-opt；固定起点/终点、`orderLocked`、`timeLocked` 作为
  pinned anchors，不跨日移动。
- 优化目标：距离优先 / 时间优先；原始与优化后距离、交通时间、节省值；
  约束列表与未满足原因。
- 不自动覆盖原始行程：后端只返回候选结果；前端 `/trip/:id/optimize?day=N`
  仅在用户点“应用优化”后保存新顺序并清空 segments；“保留原路线”直接返回。
- 无法完成真实路线比较、无可行约束或没有更优顺序时保留原顺序并显示 reason。
- 前端入口：地图菜单 → 优化路线；应用后回到对应 Day（TripPage 支持 `?day=`）。
- 截图：`rf-optimize.png`、`rf-optimize-result.png`。
- 验证：后端 **35 passed**（含 optimizer/API）；前端 **10 passed**；构建通过。
- 限制：预约时间只固定位置，未使用可靠景点开放时间做完整排程；非驾车筛选矩阵
  使用道路距离做候选，最终对比为真实路线；15 地点会产生较多高德请求。

### 编辑/优化回归修复（2026-11-28）

- 从地图 Day N 点“编辑”进入 `/trip/:id/edit?day=N`，编辑页保持该 Day；
  返回路书也带 `?day=N`，不再回到 Day 1。地图底部编辑、更多菜单编辑都已传 Day。
- 编辑页支持删除当前 Day（至少保留 1 天）：确认后删除该天及区间，后续 Day 重新编号，
  更新 startDate / endDate，写入历史栈可撤销。
- 拖拽排序改为“拖动时列表稳定 + 目标行高亮 + 松手一次 FLIP 动画”，不再拖动过程中
  反复 cancel/restart，修复频闪；落点仍按指针所在行计算。
- 优化页新增出行方式选择（自驾 / 公交 / 步行 / 骑行）；优化按所选方式计算，
  应用优化时同步更新整个行程的出行方式并清空相关 segments，避免优化结果与路书路线不一致。
- Day 标签：最多不超过视口宽度，Day 多时横向滑动；当前 Day 自动滚到可见区域；
  深色下按钮与 active 文案使用显式浅色，Day 1 不再发黑。
- 编号站点改为液态玻璃圆角方块：地图 marker、路书时间线、编辑/确认页编号共用
  半透明渐变 + blur/saturate + 内高光 + 细边；visited/current/next 保留状态色。
- 截图：`rf-trip-day8.png`、`rf-trip-day8-dark.png`（8 Day 横向滚动验证）、
  `rf-trip.png`（玻璃编号）。
- 截图：`rf-edit-day3.png`、`rf-trip-day3-back.png`、`rf-edit-day-deleted.png`、
  `rf-optimize.png`。
- 验证：前端 10 passed / 构建通过；后端 35 passed。

### 液态玻璃 Day 栏 / 面板拖动条（2026-11-28）

- 路书页 Day 栏本身改为一条完整液态玻璃轨；active Day 不再是每个按钮各自的底色，
  而是轨内一枚独立滑动的液态玻璃片，切换 Day 时按 `left/width` 弹簧滑动。
  玻璃片后面另有一层更慢、更糊的 “goo” 层跟随，移动时形成粘连/拖尾；
  玻璃轨的描边与外框保持不动，只有液态片在轨内移动。
- Day 多时轨道内部横向滚动，当前 Day 会自动滚到可见区域；新增/删除 Day 后
  液态片重新测量位置，不会停留在旧 Day。
- 编辑页 Day 栏复用同一套材质与滑动液态片；深色 active Day 改为玻璃浅字，
  修复此前把 active 文案写成 `#0f1a20` 导致 Day 1 在黑底上发黑/难读。
- 底部面板：整个 30px 抓握横条都是拖拽区；面板标题所在的整条 header 也加入
  拖拽命中区（排除按钮/输入），上下拖动时整个玻璃面板一起移动。
  抓握条改为玻璃胶囊，有高光/细边，拖拽时变宽。
- 验证：无头 Chrome 实测从 header 拖动面板，高度 320 → 472.6（中档），
  松手正常吸附；Day 8 / Day 13 横向滚动与 active 自动定位正常。
- 截图：`rf-day-rail.png`、`rf-day-rail-dark.png`、
  `rf-day-rail-many.png`、`rf-day-rail-many-dark.png`、
  `rf-edit.png`、`rf-edit-day1-dark.png`、`rf-sheet-drag.png`。
- 验证：`tsc --noEmit` 通过；前端 10 passed；`vite build` 通过；后端 35 passed。

### Day 栏收口 / 地图数字 / 圆形按钮动效（2026-11-28）

- Day 栏不再是一整块带硬边的玻璃胶囊：选到 Day 7 时不会再看到包住 Day 1–6
  的玻璃边框。现在轨道是逐渐淡出的柔和玻璃雾面，没有外框/描边/硬边；
  每个非当前 Day 仍是独立的**无边框液态玻璃小片**（半透明渐变 + 内高光），
  所以 Day 1–6 仍有玻璃感，但不会围成一个大胶囊；
  只有当前 Day 的液态玻璃片保留自己的细边和高光。
  编辑页 Day 栏同样处理，滚动到 Day 7 时不会留下前几天的胶囊框。
- 地图数字标记从“压在坐标点/地点名上”改为**玻璃数字钉**：数字块抬到坐标上方，
  中间用玻璃引线、底部用小玻璃尖指向真实坐标；高德原生地点名留在下方，
  不再被数字圆点直接压住。当前/下一个/已到访状态仍用颜色区分。
  密集 POI 的原生标签仍可能互相重叠，后续可再做标签避让。
- 圆形返回/设置/关闭按钮增加液态按压：按下时圆形与图标一起压缩，
  从触点扩散一枚液态玻璃光斑；松手用回弹曲线恢复，并带图标回弹。
  监听器在 App 级复用，所有 `.rf-icon-btn` 自动生效；减少动效时关闭。
- 截图：`rf-day7-dark.png`、`rf-edit-day7-dark.png`、`rf-trip.png`、
  `rf-icon-press.png`（按下返回键瞬间）。
- 验证：`tsc --noEmit` 通过；前端 10 passed；`vite build` 通过；后端 35 passed。

### 编辑页整块跟手排序（2026-11-28）

- 拖动排序从“只把目标行高亮、列表不动”改为**整块跟手**：
  从任意站点手柄按下后，整行（编号、名称、时间、箭头）随指针上下移动，
  其余行用 200ms 缓动让出/补上空位，行号实时重排；松手只提交一次顺序，
  再用 FLIP 收尾，避免拖动过程中反复重排导致的频闪。
- 拖到列表上/下边缘时页面自动滚动，长列表也能拖到远端；目标行用高亮提示。
- 行名改为单行省略，保证拖动换位时各行等高，不会因为长地名出现错位。
- **时间跟随新顺序重排**：顺序变化后把当天原有的到达时间槽按时间排序，
  再按新顺序分配，避免出现“回民街 09:40 → 钟楼 09:00”这种倒序；
  时间锁定的站点不自动改时间，并提示“有锁定时间的站点，时间未自动调整”。
  路线 segments 仍会清空并重新规划；不凭空编造新的交通耗时。
- 截图：`rf-edit-dragging.png`（拖动中的整块跟手与实时行号）、
  `rf-edit-dragged.png`（松手后的最终顺序与重排时间）。
- 验证：拖动实测顺序 `回民街 → 西安城墙永宁门城楼 → 西安钟楼 → …`，
  时间重排为 `09:00 / 09:40 / 11:00 / 13:00 / 13:40`；
  `tsc --noEmit`、前端 13 passed、`vite build` 通过；后端 35 passed。

### 操作按钮液态反馈（2026-11-29）

- 把圆点按钮的液态按压扩展到主要操作面：编辑、开始旅行、撤销、删除这一天、
  地图菜单里的编辑/设置、设置页可点击行、分段控件、开关、行程卡。
- 统一行为：按下压缩 + 从触点扩散液态玻璃光斑，松手用 spring 曲线回弹；
  大块（设置行、行程卡）只做很轻的压缩，避免整页晃。
- 撤销、删除这一天改成玻璃胶囊；编辑/开始旅行改成玻璃/强调色玻璃按钮；
  编辑页每个站点行也改成玻璃块（拖动中的块更亮、更深），
  开始旅行增加低幅度呼吸光环，设置内部不加持续呼吸，只保留点击反馈。
- 减少动效开启时全部关闭；`rf-liquid` 层放在文字下方，文字保持清晰。
- 截图：`rf-press-start.png`、`rf-press-delete.png`、`rf-press-settings.png`、
  `rf-press-seg.png`、`rf-edit.png`；设置页保持纸面卡片，只让可操作行出现玻璃按压。
- 确认行程页：`生成路书` 就绪时呼吸，`重新匹配` 使用更轻的呼吸光晕；
  匹配中 / 禁用时暂停，避免在忙碌状态乱闪。截图 `rf-import-confirm.png`
  （截图时仍在批量匹配，生成按钮保持禁用）。
- 动效收口（Apple-like）：去掉页面进入的 10px 上移和行程卡 hover 上抬，
  改为淡入/极轻缩放；按钮按压不再位移，只做更小的缩放 + 液态光斑，
  松手弹簧也降低过冲。编辑排序的让位从 200ms 生硬跳位改为 360ms 轻弹簧。
- 页面切换提速：View Transition 改为旧页 160ms 淡出 / 新页 240ms 纯淡入，
  去掉全屏缩放；新页面内部入场从 500–600ms + 错峰延迟压到 260–380ms
  并基本取消延迟，让页面转场和内容入场同一拍，不再“页面到了、动画还在后面追”。
- 页面转场“跟不上”的根因修复：之前 `RouterProvider` 从 `react-router-dom` 导入，
  React Router 拿不到 ReactDOM 的 `flushSync`，View Transition 会在并发渲染后
  才启动，造成旧页面先消失、新页面先出来、动画随后才补。现改为从
  `react-router/dom` 导入，并给所有带 `viewTransition` 的导航加
  `flushSync: true`，让 DOM 更新和转场快照同步发生。
- 截图：`rf-nav-settings.png`（从首页点击设置后的转场落点）。
- 验证：前端 13 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### Apple 风格选择器 / 字体温和化 / Fluid Morph（2026-11-29）

- 出行方式不再用 2×2 方块：新建页改为图标 + 短文案的液态分段控件（Apple Maps
  风格），地图菜单改为分组列表行 + 勾选；优化页保留分段控件。
- 「移到其他日期」不再用原生方块 select，改成可横向滚动的 Day 分段选择；
  StopEditor 的「去下一站」也改成四段出行方式控件。
- 新建行程的「天数」改成 − / 值 / + 的 stepper，输入控件不再是方块选择器。
- 导入方式从两列网格改成三列分段条。
- Fluid Morph：为首页 FAB → 添加行程面板、地图设置圆钮 → 菜单面板，
  以及添加地点 / 编辑地点 / 匹配地点面板接入胶囊→面板形变。临时玻璃表面从
  触发按钮的矩形尺寸和全圆角，无缝长到面板最终尺寸与 28px 圆角，
  使用 `cubic-bezier(0.16, 1, 0.3, 1)` 高阻尼曲线；面板内容后半段淡入。
- 返回/设置圆钮按压改为 `scale(0.96)` + 深内阴影，释放轻超调回弹；
  编辑页地点列表使用 0.02–0.335s 的错峰 Spring Cascade，每项轻微上滑入场。
- 字体：标题、字段标签、设置行、主要按钮、菜单和模式选择改用霞鹜文楷；
  正文/数字/提示保留 UI sans。默认 ink 改成暖棕 `#2b241d`，减少纯黑黑体。
- 截图：`rf-new.png`、`rf-trip-menu.png`、`rf-edit-editor.png`、
  `rf-morph-probe.png`、`rf-morph-fab-done.png`、`rf-icon-press.png`、
  `rf-home-tilt.png`。
- 验证：前端 13 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### 首页卡片 3D 倾斜 / 反射流光（2026-11-29）

- 首页「最近」行程卡跟随指针/触摸位置做 `perspective(1000px)` 的
  `rotateX/rotateY`，最大约 8.5°/10.5°，内部 mini route 继续做视差位移。
- 卡片表面增加跟随同一点的径向反射流光；按压/移动时出现，松手淡出。
- 指针释放后使用 `620ms cubic-bezier(.22,1.18,.36,1)` 高阻尼 spring 回正；
  卡片内容不做突兀位移，减少动效时关闭倾斜与流光。
- 截图：`rf-home-tilt.png`。
- 验证：前端 13 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### 搜索 / 长按菜单 / 过去行程预览（2026-11-29）

- 首页右上角新增圆形玻璃搜索钮，直径与旁边设置圆钮一致（40px）；
  展开时同一组件从 40px 圆变成顶部整行搜索条（高度 44px、圆角 16px），
  下面内容随布局下移；收起时回成圆形，并带慢半拍的模糊 goo 层形成粘连。
  输入框在宽度落定后再淡入并聚焦；点击搜索组件外的空白区域收起。
- 搜索覆盖首页所有行程的已分配地点和未分配地点，按名称/地址/城市/
  行程名做包含 + 字符顺序的模糊匹配；结果显示行程、Day、地址，点选进入对应 Day。
- 添加地点 / 匹配地点的结果行使用更快的 Spring Cascade（0.3s，12–36ms 错峰），
  比编辑列表更快。
- 编辑页 Day 和地点支持长按 420ms 打开上下文预览：背景模糊变暗，
  选中项浮起为玻璃预览卡，菜单弹簧展开；菜单项为打开 / 编辑、重命名、删除，
  删除固定排最后并使用红色。重命名在菜单内联输入，不跳系统弹窗。
- 首页「过去」行程卡点击左侧卡片不再直接进地图，而是从卡片矩形做共享元素
  放大到路线回顾面板：背景与卡片平滑缩放，展示每天 `地点 A → 地点 B → …`；
  底部「回望」按钮才导航到地图路书。
- 首页“新建行程”空状态和按钮改成液态玻璃；移除了 FAB → 添加行程面板的
  夸张形变，避免点加号时图标乱窜；其他胶囊→面板仍保留 Fluid Morph。
- 截图：`rf-home-search.png`、`rf-context-day.png`、`rf-context-stop.png`、
  `rf-preview-past.png`、`rf-home.png`。
- 搜索进一步按最新反馈调整：搜索圆钮与设置圆钮同为 40px；展开时是顶部整行
  搜索条并推动下方内容下移；结果列表在文档流内，不横向/纵向溢出屏幕。
  点击搜索区域外的空白收起；收起时一个独立 goo 浮层从搜索条尺寸缩小到圆钮，
  形成粘连拖尾，内容只做一次正常布局归位。
- 过去行程：点击卡片（含左侧缩略图）打开共享元素路线回顾，不进入地图；
  背景与卡片连续缩放，路线按 `地点 A → 地点 B → …` 排列，底部「回望」
  才进入地图。截图 `rf-preview-past.png`。
- 已移除首页 FAB → 添加行程面板的夸张形变，避免加号乱窜；其他胶囊面板
  仍保留 Fluid Morph。
- 添加地点 / 匹配结果地址行加快速 Spring Cascade；长按 Day / 地点弹出
  模糊变暗的上下文预览菜单（打开/编辑、重命名、删除，删除红色置底）。
- 截图：`rf-home.png`、`rf-home-search.png`、`rf-search-close.png`、
  `rf-context-day.png`、`rf-context-stop.png`、`rf-preview-past.png`。
- 验证：前端 13 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### AMAP_UNREACHABLE 修复（2026-11-29）

- 现象：后端重启前所有 `/poi/search`、`/routing/segment` 都返回 502
  `AMAP_UNREACHABLE`，但直接请求 `restapi.amap.com` 正常。
- 根因：运行中的后端进程继承了失效的 HTTP(S) 代理环境；`httpx` 默认
  `trust_env=True`，把 AMap 请求错误地发往未运行的本地代理。
- 修复：AMap Web Service client 与 `/_AmapService` 代理 client 显式
  `trust_env=False`，并记录 transport error 类型；重启后端后 POI 与步行
  路线均恢复 200。AddStopSheet 不再把 `AMAP_UNREACHABLE` 原始错误码
  直接显示给用户，改为“高德服务暂时连不上，稍后再试”。
- 验证：`POST /api/v1/poi/search` 返回真实钟楼候选；
  `POST /api/v1/routing/segment` 返回 1596m / 1277s 步行路线。

### Phase 5 编辑（2026-11-28）

- 编辑页 `/trip/:id/edit`：行程名、Day 切换 / 加日期、地点列表。
- 拖拽排序（grip 手柄）：拖动时整行抬起，穿过其他行时实时换位，其余块用
  FLIP 320ms 弹性滑动；已移除上下箭头，避免小按钮连点。
- 删除；跨日移动。
- 点站编辑：当前地址 + 更换地点（高德 POI 重新搜索，更新坐标 / POI ID /
  地址并清空当天 segments）、到达时间、停留分钟、交通方式、锁定顺序 / 时间、备注。
- 撤销最近修改（快照栈，最多 20 步）。
- 地点 / 顺序 / 日期 / 交通变化会清空受影响日期的 `segments`，路书页重新请求真实路线。
- 已实现；真实路线重算与批量测试待验。

### 设置 / 主题 / 语言 / 液态玻璃（2026-11-28）

- 设置页 `/settings`：首页右上角设置按钮进入。
  - 外观：浅色 / 深色 / 自动（跟随系统）；地图样式（极简白 / 月光银，
    深色模式自动使用高德夜间地图）；减少动效。
  - 语言：简体中文 / English。界面文案切换覆盖首页、路书、编辑、新建、
    添加地点、导入、站点编辑与设置；地点名、备注、用户输入的行程标题保持原文。
  - 旅行：新行程默认方式（自驾 / 公交 / 步行 / 骑行）作为新建时的初始选择；
    显示距离与耗时开关。
  - 数据与隐私：本地行程统计、导出全部行程为 JSON、从 JSON 恢复、
    清空本地数据（确认后删除 IndexedDB 行程）；数据保存在浏览器 IndexedDB。
  - 关于：版本 0.1.0、界面字体、高德地图来源、本地优先说明。
- 设置持久化：Zustand `persist` → `localStorage`（`routeflow:settings`）。
- 深色主题：CSS token 覆盖 + 高德 `amap://styles/dark`；`theme-color`
  与首屏内联脚本同步，避免深色首屏闪白。
- 液态玻璃：分层半透明渐变、`blur(26–46px) saturate(190–200%)`、
  顶部内高光、0.5px 发丝边、指针跟随的镜面高光、深色材质变体。
  浅色材质加了冷调半透明底、镜面高光与更明显的外阴影，避免白底上“玻璃消失”；
  应用于顶栏、日期切换、底部面板、地图菜单、导入/编辑面板、悬浮按钮、设置返回按钮。
- 动效：React Router View Transitions 页面转场；底部面板 460ms 弹性高度
  与越界阻尼；地图站点、时间线、设置分组的错峰入场；按钮/分段控件按压回弹；
  `prefers-reduced-motion` 与“减少动效”双重关闭。
- 地图浅色修复：高德内置 `amap://styles/grey` 实际是深色底图，导致浅色主题下
  地图仍发黑；已移除“雅致灰”，改为确认浅色的 `amap://styles/light`（月光银）。
  `localStorage` 里旧的 `mapStyle:"grey"` 在 rehydrate 时回退到 whitesmoke。
- 行程级出行方式：Trip 增加可选 `travelMode`；新建页提供
  自驾 / 公共交通 / 步行 / 骑行 的 2×2 方块选择；地图右上角菜单可整程切换，
  同步所有 Day / Stop 的 `transportToNext` 并清空 segments 重新规划。
  设置页的旧“默认交通方式”改为“新行程默认”，只影响新建时的初始值。
- 地图功能菜单：右上角滑杆按钮打开玻璃菜单，包含出行方式、编辑行程、设置；
  不再只有地图和点位。菜单支持点外关闭、mode 选中勾、按压回弹。
- 路线错误友好化：后端不再把高德原始 `info`（如 `CUQPS_HAS_EXCEEDED_THE_LIMIT`）
  塞进用户消息；QPS 映射为 `AMAP_RATE_LIMITED`。前端按错误码显示
  “这段路暂时没有找到合适路线…”“路线服务有点忙…”，并给“重新规划”按钮；
  时间线失败段显示“暂无路线”。原始错误码不再出现在路书面板。
- 字距：正文/黑体 UI 提升到 0.025em，区块标签 0.06em，按钮/菜单 0.03em；
  文楷标题保持原有节奏。
- 截图：`prototype/rf-shots/rf-{home,settings,settings-bottom,new,trip,edit}.png`；
  `rf-edit-dragged.png`（整块拖拽换位后）、`rf-edit-editor.png`（地址 / 时间编辑）、
  `rf-replace-place.png`（更换地点搜索）、`rf-trip-menu.png`（地图出行方式/设置菜单）、
  `rf-new.png`（新建时的 2×2 出行方式）；`*-dark.png`（首页/设置/路书）；
  `rf-{home,settings,new,trip}-en.png`；`rf-trip-silver.png`（月光银底图）。
- 验证：`tsc --noEmit` 通过；前端测试 10 passed；后端测试 35 passed；
  `vite build` 通过；拖拽排序用无头 Chrome 指针事件实测换位成功。
  真机上的触控拖拽、玻璃性能与主题切换仍建议实际点一遍。

### 真实 Key 验证（2026-11-28）

- `health`：`amapConfigured=true`，`amapSecurityConfigured=true`。
- 地图：AMap 容器、Canvas、瓦片、标准样式、两个站点标记均加载；
  CDP 确认 `window.AMap` 与 `© AutoNavi`。
  初版地图容器 `absolute inset-0` 子元素高度为 0，导致 canvas 不可见；
  已改为父容器显式 340px + 子容器 100%，诊断 466×340，无头截图可见真实地图。
- POI：钟楼 / 西安，返回 5 个真实候选与真实 POI ID。
- 步行：7269 m / 5815 s / 245 点。
- 骑行：7045 m / 1691 s / 217 点。
- 驾车：7785 m / 2667 s / 193 点。
- 公交：8079 m / 3247 s / 96 点，8 个步行/公交/铁路子区间。
- URI：页面已生成四种链接；Android 真机唤起未测。
- 已知小问题：`/_AmapService/v3/log/init` 404（高德日志接口）与 `favicon.ico`
  404，不影响地图与路径；后续清理。

### Phase 7 旅行执行模式（2026-11-29）

- 新增 `/trip/:tripId/execute?day=N`：当前 Day、日期、已完成/跳过数量、
  进度条、当前目标、交通方式、停留时间、备注、今日全部站点列表。
- 目标状态按需求转换：点击导航写入 `en_route`；用户主动“标记已到达”才写入
  `visited`；“跳过”写入 `skipped`；已游览/已跳过可在列表中恢复为 `pending`。
  不自动获取到达状态。
- 目标默认取第一个未完成站点；完成后自动推进到下一站；用户可直接点列表中的
  待游览/正在前往站点切换目标。当前目标 id 存在 `sessionStorage`，
  从高德 App 返回后恢复当前 Day、进度和目标。
- 导航按钮使用现有 `buildAmapNavigationUrl` 构造高德官方 URI；点击后先保存
  `en_route` 并交给高德 App，返回后仍需人工确认。地点缺坐标时禁用导航并允许
  复制名称/地址/坐标；另提供“无法打开高德？复制地点信息”备用操作。
- 执行页采用大按钮、低信息密度、玻璃卡片和文楷标题；Day 切换使用分段控件。
- 完成态“今天的路线走完了”按字逐个 blur + 上滑 + 轻回弹入场；
  移除了灰色的黑体说明字，返回路书改为紧凑的胶囊文字按钮，不再撑满卡片。
- 底部路书页的“开始旅行”已从占位 toast 改为进入执行模式。
- 截图：`rf-execute.png`、`rf-execute-dark.png`、`rf-execute-mark.png`、
  `rf-execute-done.png`。
- 验证：前端 17 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。
  高德 URI 的 Android 真机唤起、原生定位和朝向仍需人工验收。

### Apple HIG / Liquid Glass 对照整改（2026-11-29）

- 参考 GitHub 上的 `tzzs/apple-design-skill`（Apple HIG 摘要）和
  `al1h3n/apple-skills` 的 `liquid-glass` skill：
  - 玻璃只留在功能层：顶部栏、底部面板、菜单、搜索、FAB、按钮；
  - 内容层的执行下一步卡片、完成卡片、编辑站点行、过去行程预览卡、
    首页空状态改回实心 surface / hairline / 轻阴影，不再用玻璃；
  - 玻璃面板内的次级按钮改为填充材质，避免 glass-on-glass；
  - Day 选中态从第二层玻璃改成 burn capsule（实心选中填充），
    保留滑动和 goo 拖尾；
  - 返回/设置/搜索圆钮和通用 icon 按钮提升到 44pt 命中尺寸，
    搜索圆钮与设置圆钮同尺寸；
  - 主操作仍只有一个 tinted 按钮，删除使用红色文字；保留文楷作为
    产品 display 字体，数字/状态等系统信息仍用 UI sans。
- 截图：沿用 `rf-home.png`、`rf-home-search.png`、`rf-execute.png`、
  `rf-execute-done.png`、`rf-edit.png`；玻璃材质调整后建议真机再确认对比度。
- 验证：前端 17 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### 路线箭头 / 主页减字（2026-11-29）

- 路线新增高德风格方向箭头：在每条真实道路 polyline 上按距离放置白色小箭头
  （AMap Marker + bearing 计算）；密度随地图 zoom 增加，放大到导航级别时
  每段最多 18 个，缩小则自动变少。路线坐标仍来自高德真实道路接口。
  高德 JS API 的路线插件本身不暴露箭头样式，所以使用 Polyline 几何 + 自绘箭头。
- 主页减少小字：去掉“最近”标签、实时下一站小字、重复日期范围；
  空“过去”区不再显示空新建卡片。
- 保留 RouteFlow 品牌但改为 UI sans、11.5px、600、宽字距大写；
  当日日期改为深色文楷 14px，不再使用灰色小字。
- 当前行程卡显示这一天的真实日期 + Day 主题；
  底部只保留站数和进度，留白明显增加。
- 截图：`rf-trip.png`、`rf-home.png`。
- 验证：前端 17 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### 首页 FAB 修复（2026-11-29）

- 加号乱跳根因：液态按压的通用类 `.is-liquid-target` 强制 `position:relative`，
  覆盖了 FAB 的 `position:absolute`，导致按下后回到文档流左下角并被裁切。
- 改为仅在 computed position 为 `static` 时添加 `.is-liquid-relative`；
  absolute/fixed 元素（FAB、搜索图标）保持原定位。真实鼠标按下实测 FAB
  仍为 `position:absolute`，rect 保持右下角。

### 导入文件页重做（2026-11-29）

- 按 Apple HIG 与参考图重做文件导入：单张白色大卡，虚线拖拽区，
  蓝色上传图标光晕，弱化格式提示；一次只保留一个蓝色主操作。
- 文件卡内含已选文件行：格式/大小/已就绪元信息、蓝色进度条、右上移除；
  识别中进度条改为不确定进度动画；支持拖拽和点击选择。
- 底部改为「取消」+「开始识别」两个 52px 胶囊按钮，主按钮使用蓝色渐变。
- 去掉不必要的小字：上传格式说明、目的地城市外置标签、AI 状态脚注、
  文件“已就绪”状态；只保留文件格式/大小、错误和必要进度信息。
- 图片模式复用同一卡面；文字模式改为无边框大文本区卡片。
- 截图：`rf-import-file.png`。
- 验证：前端 17 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。

### Phase 8 历史行程 / PWA（2026-11-29）

- 首页历史列表保留，长按过去行程打开上下文菜单：打开路线回顾、重命名、
  复制（新 ID、状态重置为 pending、segments 清空）、导出 Markdown、删除。
- 首页模糊搜索现在同时搜索行程名、已分配地点和未分配地点；点行程结果进入行程。
- 每份行程可导出 Markdown（标题、日期、分日站点、到达时间、停留、交通、地址、备注）。
- JSON 导入/导出与清空仍由设置页负责。
- PWA：新增 `manifest.webmanifest`、192/384/512/maskable 图标、apple-touch-icon、
  production service worker；导航请求 network-first + app shell 回退，静态资源
  cache-first；高德跨域资源和 API 不缓存，离线地图底图会空白。
- 离线时显示顶部状态胶囊“离线 · 地图不可用，行程仍可查看”。
- service worker 只在 production 构建注册，避免干扰 Vite HMR。
- 验证：前端 18 passed；`tsc --noEmit`、`vite build` 通过；后端 35 passed。
  PWA 安装、离线启动和 Android 返回进度仍需真机验收。

### V1.1 UI 改造第一轮（已由 RouteFlow UI 取代，2026-11-29）

- 依据《RouteFlow V1.1》撤销 RouteFlow 社区/个人主页方向，社区、账号、社交不进入 UI。
- 移动一级导航改为：行程 / 地图 / 新建 / 历史 / 设置；设置页进入 Tab 布局。
- 宽屏保持 430px 手机壳和底部 TabBar；不做桌面侧栏，优先保证手机感。
- 新增 `/map` 地图 Tab：当前旅行、Day 切换、真实高德地图/路线摘要、
  打开完整路书和编辑；无行程时显示创建入口。
- 新增 `/new` 新建页：上传攻略、粘贴文本、手动新建三个入口；手动表单在 `/new/manual`。
- 新增 `/history` 历史页：搜索、打开、重命名、复制、删除、Markdown 导出。
- 首页增加上传/粘贴/手动新建快捷入口，最近旅行只显示 3 条，并链接全部历史。
- 测试样例不再默认注入；仅显式 `?demo=1` 时加载，避免把演示数据冒充正式行程。
- 字体改为文楷优先、Apple 平台拉丁字符优先 SF；移除中文黑体回退和负字距大标题，
  统一 0.02em 左右字距；中文页面标题改为常规字重。
- 新增 `v11.css` 设计 Token、移动 TabBar、宽屏手机壳、地图/新建/历史页面样式。
- 尚未完成：桌面地图+行程列表双栏、自动保存状态、地图与列表桌面级双向联动、
  iPhone/Android 真机与 PWA 安装验收；桌面侧栏/双栏按用户偏好暂缓。

### RouteFlow Apple-inspired UI 第一轮（2026-11-29）

- 恢复 RouteFlow 五栏：探索 / 旅程 / 记录 / 社区 / 我的；中心「记录」为现有页面。
- 保留现有 `/map`、`/new`、`/new/manual`、`/history`、`/settings` 等路由为次级页面。
- TabBar 一级导航移除 `viewTransition/flushSync`，修复真实移动端首次点击消失的问题；
  自动 smoke 覆盖“探索 → 记录 → 社区 → 我的 → 旅程 → 探索”首击导航。
- 首页移除上一轮新增的上传/粘贴/手动快捷行；恢复原有 FAB + ImportSheet 创建入口。
- 新增 `tt.css`：按 UI 规范建立颜色、玻璃材质、圆角、阴影和动效 token；普通内容卡
  使用实色表面，玻璃只用于 Tab、地图搜索、定位和浮层。
- 探索页：轻量品牌、单一玻璃搜索框、独立定位按钮、紧凑底部摘要，地图保持主视觉。
- 我的：透明统计分栏、城市 pill、轻量徽章、统一入口列表，移除底部灰色说明。
- 社区：保留“本地版暂未开放”及原有按钮行为，压缩留白，不新增社交内容。
- 记录：统一到新 token，保留原有照片/文字/位置/关联旅程和 IndexedDB 逻辑。
- 字体：中文文楷，Apple 平台拉丁字符可走 SF Pro；无黑体回退和负字距大标题。
- 第二批：路书、旅行执行、首页和全局旧 token 桥接到 RouteFlow 系统；
  底部 Sheet、Day Selector、执行卡片、导航按钮和首页旅行卡片统一实色表面/玻璃层级。
- 业务代码、API、数据 schema、地图/POI/路线/导航/AI 逻辑未修改。
- 第三批：导入、识别确认、编辑、优化、设置接入统一 token、实色表单/分组列表、
  按钮和语义状态样式；现有业务与提交流程不变。
- 编辑页接入真实自动保存状态（保存中 / 已保存 / 保存失败），使用现有 saveTrip/undo
  流程，不新增保存逻辑；E2E 已断言“已保存”。
- 全局增加 focus-visible 焦点样式，补强主要触控目标。
- 新增 `useFocusTrap`：Record、StopEditor、AddStop、PoiMatch、ImportSheet、ContextMenu
  支持焦点陷阱、Escape 关闭（原有支持者不重复）和关闭后焦点返回。
- 一级页面加入 220ms 淡入、Tab 选中图标微动效，并在减少动效下禁用。
- 路书详情在 1024px 以上切换为地图主区域 + 400px 行程列表侧栏，
  覆盖式 Sheet 仅保留在移动端；E2E 已断言双栏尺寸。
- 1024px 以上新增左侧悬浮图标导航，隐藏移动 TabBar，一级内容加宽；
  Explore 地图使用整幅内容区，其他一级页面使用受控最大宽度。
- 尚未完成：截图基线、完整键盘走查与 iPhone/Android 真机验收；
  iPad/桌面 hover 与键盘细节仍在回归。

### Phase 9 自动化测试与交付（2026-11-29）

- 前端 36 个单元测试、TypeScript、Vite production build 通过。
- 后端 41 个测试通过；健康接口和真实高德 POI/路线已回归。
- 新增 `scripts/smoke-e2e.mjs`：无头 Chrome 验证
  360/375/390/412/430/768/1024/1440px 布局，路书/编辑日期与上下移动/持久撤销/
  路线缓存/手动新建/执行/滚动恢复/标记到达。localhost、LAN HTTP
  和 production preview 均通过。
- production preview + Service Worker 断网回归通过：app shell、本地行程、
  执行页在离线状态下仍可打开。
- 修复 LAN HTTP 下 `crypto.randomUUID` 不存在导致创建/导入行程失败：
  新增 `createId`（randomUUID → getRandomValues → 时间随机）并替换全部 14 处调用。
- 导入确认页把 AI 的 `null` / `inferred` 等技术警告改写为可操作的中文提示，
  同类信息去重；AI 系统提示同步要求不输出实现词。
- 路线区间写入 IndexedDB，按起终点+交通方式复用；编辑只失效受影响区间。
- 编辑页补日期修改、上下移动；撤销历史写入 IndexedDB，刷新后仍可用。
- 执行页保存并恢复滚动位置；地图失败区间灰色虚线，点选联动列表。
- 每日统计补齐已规划区间、停留时间、未规划数量。
- 后端新增 IP 滑动窗口限流（`RATE_LIMIT_PER_MINUTE`）；导入页增加 AI
  数据传输提示；上传限制从 health 接口下发，前后端配置一致。
- JSON 导入抽为 `tripTransfer`：导出带 schema 版本，导入会迁移旧字段、
  跳过未来版本/无效条目；新增 5 个测试。
- 新增不支持文件类型、伪造图片、文件数量超限、高德配额耗尽的回归测试；
  前端 POI 搜索统一把配额不足显示为可读提示。
- 新增 `docs/deployment.md`：环境变量、Nginx SPA/代理、PWA HTTPS、Service Worker、
  验收命令和 Android 真机必测项。
- 新增 `docs/acceptance.md`：自动化结果、功能核对、已知限制和未完成真机项。
- PWA 增加“新版本可用 · 刷新”更新提示；Service Worker 增加 skipWaiting 消息。
- Android 真机的 PWA 安装/断网、高德原生导航/定位/朝向仍是明确未完成项，
  未在验收中声称通过；桌面无头 Chrome 的离线回归已通过。

## 阶段状态

| 阶段 | 状态 |
| --- | --- |
| Phase 0 关键技术验证 | IMPLEMENTED / MANUAL_TEST_REQUIRED |
| Phase 1 项目基础架构 | TESTED |
| Phase 2 基础手动路书 | IMPLEMENTED（首页/路书 + 手动新建/加地点/加日期/自动保存） |
| Phase 3 Markdown / 文本识别 | IMPLEMENTED / TESTED（本地解析 + AI 适配器 + 确认页 + 批量 POI） |
| Phase 4 图片 / 思维导图识别 | IMPLEMENTED / TESTED（图片压缩 + 多模态 AI + XMind/FreeMind/OPML + 合并冲突） |
| Phase 5 完整行程编辑 | IMPLEMENTED / TESTED（拖拽/上下移动/日期/持久撤销/锁定/跨日/局部区间失效） |
| Phase 6 智能路线优化 | IMPLEMENTED / TESTED（道路矩阵 / NN+2opt / 约束 / 对比 / 应用） |
| Phase 7 旅行执行模式 | IMPLEMENTED / MANUAL_TEST_REQUIRED |
| Phase 8 历史行程 / PWA | IMPLEMENTED / MANUAL_TEST_REQUIRED |
| Phase 9 完整测试与交付 | AUTOMATED PASS / ANDROID MANUAL REQUIRED |
| RouteFlow UI 第一轮 | 五栏/探索/我的/社区/记录已改；其余页面与双端真机待完成 |

## 下一步

1. 打开 `http://localhost:5190/`，确认探索 / 旅程 / 记录 / 社区 / 我的五栏；
   宽屏确认仍是居中的手机壳和底部五栏。
2. Android 手机同一 Wi-Fi 打开当前 Vite 开发地址的局域网 IP（当前开发验证端口为 5190）；
   Phase 0 验证页继续用于四种 URI 测试。
3. 把真机结果填入 `docs/phase0-verification.md`。
4. 自动化测试和桌面 PWA 离线回归已通过；仍需 Android 真机完成
   高德 App 唤起、定位、朝向、PWA 安装与断网启动验收。
5. 设置后续：数据占用明细；Android 真机上复验主题切换与 View Transitions。

## 用户反馈待办（Phase 完成后处理）

1. 更换地点可反复更换，连续换多次不能乱跳。
2. 行程名自定义已进入导入确认页；后续接 AI 生成名称（DeepSeek 文本可用）。
3. 地图数字已抬到坐标上方、不再压住原生地点名；路线方向箭头和直接选中第 N 个站点仍待做。
4. 减少黑体，更多让文楷承担标题、地名和重点文字。
5. 添加天数过多时，编辑页 / 路书 Day 标签已横向滚动并自动定位当前 Day；
   路书 Day 栏与编辑页 Day 栏均为液态玻璃轨，active 液态片滑动 + goo 粘连拖尾。
6. 路线错误已友好化；如仍出现旧文案，刷新并清理旧缓存。
7. 已修复：Day 编辑/返回保持当前 Day；支持删除 Day；拖拽频闪；优化页出行方式；
   Day 标签横向滚动/深色可读；编辑页深色 active Day 不再黑字；Day 液态片滑动；
   非当前 Day 的无边框玻璃小片；Day 栏不再残留前几天玻璃边框；
   编辑页拖动排序整块跟手 + 实时让位/行号 + 自动滚动；
   地图数字上移不压地点名；圆形按钮及主要操作按钮液态按压；
   顺序变化后时间按原有时间槽重排（锁定时间除外）；面板 header 整条可拖动；
   编号液态玻璃块。

## 需要用户提供

- Android 手机（URI 唤起、原生定位、朝向）。
- AI 文本已配置（DeepSeek）；图片需要视觉模型 + `AI_SUPPORTS_VISION=true`。

## 已知缺口与风险

- 语言切换只覆盖界面文案；地点名、备注、用户行程标题等用户内容保持原文。
  后端错误信息与 Phase 0 诊断页仍为中文。
- 设置页 JSON 导出/导入已有版本迁移和单元测试；Android 真机文件选择仍待验证。
- View Transitions 依赖浏览器支持；不支持时 React Router 会退回普通导航。
- 需求文档 2.1 / 2.2 / 6.2 / 7.1 四节为空，需补齐技术栈、路由、接口清单。
- 地图仍缺手动选点、网页当前位置、独立景点详情卡；地图点选目前联动列表。
- POI 搜索缺地点类型/地址约束和景区入口专门流程。
- 路线优化未接入可靠开放时间，混合交通方式按整趟行程单一方式计算。
- 路线优化 N² 请求配额；优先用 `v3/distance` 批量矩阵。
- 公交返回多段，已实现子区间解析；真实数据待验证。
- XMind `content.json` / `content.xml` 两代格式已分别处理；多画布会合并并提示冲突。
- PWA 离线不缓存高德瓦片；地图空白是预期。
- 高德 App 唤起、原生定位、手机朝向未做真机验证，不能声称完成。

## Android 底部导航水滴切换（2026-11-30）

- TESTED：原生选中高亮沿导航栏滑行，拉伸后分离小尾滴，最终回弹。主水滴高度设为 62dp，上沿贴近相机圆圈上沿，下沿覆盖到标签下方并留出导航栏边距，折射强度为 85%。
- TESTED：发布包编译通过，与现有评委包签名一致。已在 Android 35 模拟器覆盖安装，检查相邻 Tab 切换与导航栏内对齐。
- MANUAL_TEST_REQUIRED：真实手机上的长距离切换和光学表现仍需复验。
