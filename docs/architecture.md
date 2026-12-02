# 架构

## 现状

RouteFlow 五栏 UI 第一轮已落地。一级路由为 `/` 探索、`/journeys` 旅程、
`/records` 记录、`/community` 社区、`/profile` 我的；`/map`、`/new`、`/history`、
`/settings` 等保留为次级路由。宽屏保持 430px 手机壳与底部 TabBar。探索、我的、
社区、记录使用 `tt.css` 的 Apple-inspired 材质；路书内页继续使用温纸/文楷。
自动化测试、响应式与 PWA 离线回归通过；其余流程页视觉和 iPhone/Android 真机待收口。

## 技术栈

- 前端：React 19、TypeScript、Vite 8、Tailwind 4、Zustand、idb
- 后端：FastAPI、Pydantic 2、httpx、uvicorn
- 地图：高德 JS API 2.0、Web Service API、URI API
- 存储：IndexedDB；V1 不做账号与服务端数据库

## 运行时拓扑

```
浏览器 (5180)
   ├── /api/*            → Vite proxy → FastAPI (8000) → 高德 Web Service
   ├── /_AmapService/*   → Vite proxy → FastAPI (8000) → 高德 JS API 服务
   └── 高德 JS API 脚本  → webapi.amap.com
```

生产环境需要把 `/api` 与 `/_AmapService` 反向代理到 FastAPI；前端不要直连
高德 Web Service。

## 高德接入

### JS API 2.0

- 脚本：`https://webapi.amap.com/maps?v=2.0&key=<VITE_AMAP_JS_KEY>`
- 安全配置：`window._AMapSecurityConfig = { serviceHost: "<origin>/_AmapService" }`
- 后端 `/_AmapService/{path}` 只允许 `v3/`、`v4/`、`v5/` 前缀，
  转发到 `restapi.amap.com` 并追加 `jscode`；`v4/map/styles` 转发到
  `webapi.amap.com`。
- 该路径不是开放代理，前缀不匹配直接拒绝。

### Web Service

- 后端持有 `AMAP_WEB_SERVICE_KEY`，前端永远不接触。
- `POST /api/v1/poi/search` → `/v3/place/text`
- `POST /api/v1/routing/segment`：
  - 步行：`/v3/direction/walking`
  - 驾车：`/v3/direction/driving`
  - 公交：`/v3/direction/transit/integrated`，必须传 `city`
  - 骑行：`/v4/direction/bicycling`，返回 `data.paths`，不是 `route.paths`
- 骑行接口使用 `errcode`，不走 v3 的 `status` 校验。

### URI

`frontend/src/services/navigation.ts` 生成：

```
https://uri.amap.com/navigation?to=<lng>,<lat>,<name>&mode=<car|bus|walk|ride>
  &coordinate=gaode&src=RouteFlow&callnative=1
```

网页只负责把目标交给高德原生 App；不读取高德内部定位或朝向数据。
真机唤起必须人工验收。

## 本地优先

- `frontend/src/services/storage.ts` 使用 IndexedDB（idb，DB v3）保存 `Trip`
  和编辑撤销历史；旧数据库会原地升级。
- 路线区间保存在 `TripDay.segments`，按起终点和交通方式复用；重排只计算
  新增或失效的区间。
- 游览进度、执行目标、滚动位置使用 sessionStorage 恢复；设置使用 localStorage。
- JSON 导入导出用于浏览器数据被清除后的恢复，导入会检查 schema 版本。
- 高德数据的缓存范围符合服务条款；不批量缓存瓦片。

## 安全

- `backend/.env` 只存服务端秘密；`.env` 与 `.env.local` 已 gitignore。
- `VITE_*` 变量视为公开信息；JS Key 只放前端。
- 日志只记录请求路径、状态码与 infocode，不记录 Key 与用户完整攻略。
- 所有接口统一 `requestId`，错误返回统一 envelope。
- 上传限制由后端配置并通过 health 下发；ZIP/XML 安全验证已覆盖。
- 业务 API 使用单进程 60 秒滑动窗口限流（默认 300 次/分钟/IP）；
  多 worker 部署需换成 Redis 等共享限流。
- 导入页在调用 AI 前提示文字/文件会发送到配置的 AI 服务。

## 设计

RouteFlow 第一轮使用 `tt.css` 定义系统蓝、分组背景、玻璃 Regular/Clear、
实色表面、圆角、阴影和动效 Token。玻璃只用于 Tab、地图搜索、定位和必要浮层，
普通内容卡保持实色。中文优先文楷，Apple 设备上的拉丁字符使用 SF Pro；不使用
中文黑体、负字距大标题或全屏玻璃拟态。路书保留“纸上路书”的暖纸与文楷气质。

## 已知缺口

- 第一轮只覆盖探索、我的、社区、记录和全局导航；路书、执行、首页等仍需视觉收口。
- 宽屏保持手机壳和底部五栏；桌面侧栏/双栏暂缓。
- 自动保存状态条、无障碍焦点管理和键盘完整路径尚未完成。
- 地图手动选点、独立景点详情卡尚未实现；地图点选联动了列表。
- 当前地图定位能力需要 HTTPS/localhost。
- POI 类型/地址约束、景区入口专门选择未实现。
- 路线优化未接入开放时间；混合交通方式按整趟行程单一方式计算。
- 图片识别需要多模态 AI，当前部署为 DeepSeek 文本模型。
- 高德真机唤起、原生定位、朝向和 Android PWA 安装未验收。


## 本地数据基础（2026-11-29）

- 数据库：IndexedDB `routeflow`，版本 5；保留 v1–v3 stores，新增本地用户、偏好、草稿、
  编辑历史、应用会话、元数据和预留临时资源。
- 旧 Trip 自动包装为 `StoredTrip { ownerId, revision, data }`；UI 仍读取原 Trip。
- 所有页面通过 `services/storage.ts` 的 repository 门面访问数据，不直接打开 IndexedDB。
- 保存：按 Trip 串行队列 + revision；支持 `expectedRevision` 乐观锁；
  保存前做 ID/坐标/日期/路线引用校验；启动时将残留 `loading` 路段恢复为 `pending`。
- 身份与偏好：本地 `LOCAL` UUID；偏好持久化在 IndexedDB，启动时与 localStorage
  启动配置按时间戳对账。
- 恢复：`trip_drafts` 用于导入草稿，`app_sessions` 用于执行页 Trip/Day/地点/滚动位置。
- 新增 `moments`、`momentMedia`、`momentMediaBlobs`（05 Moment）；媒体 Blob 独立存储；
  旧 `journal` 复制迁移到 Moment，不删除原数据。
- Moment 快速记录、一次性定位/地图选点、Trip/Day/Stop 关联、时间线、详情、删除撤销；
  Home/Trip/Execution/Records 入口；不做后端上传/云同步/社区。
- 完整工作区 JSON 备份包含 Trips、偏好、Moment 和 Base64 媒体；不是 ZIP。
- 04 智能行程规划尚未实现：收到的 04 文件与 03 相同且截断。
- 边界：仍不实现账号、云同步、社区、后台轨迹；离线地图瓦片不缓存。
