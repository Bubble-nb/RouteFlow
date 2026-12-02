# RouteFlow — 留痕系统（Phase 1 原型）

日期：2026-11-29  
状态：**Phase 1 可运行原型，不可直接公开部署。**

原始设计要求账号体系、内容审核、PostGIS、后台定位、公共社区治理与真机通知。
本轮先落地一条真实可走通的闭环：地图发现空间节点 → 查看节点留痕 →
在当前位置发布 → 点赞/我也遇见了/有帮助 → 简短评论。

## 已完成

### 后端

- 新增 SQLite 原型存储 `backend/data/trace.sqlite3`（已加入 `.gitignore`）。
- 表：`trace_nodes`、`traces`、`trace_reactions`、`trace_comments`、`trace_credits`。
- API：
  - `GET /api/v1/trace/nearby`：半径/数量检索空间节点，返回真实距离；
  - `GET /api/v1/trace/nodes/{id}`：节点摘要 + 最多 30 条公开留痕；
  - `POST /api/v1/trace/eligibility`：额度、5 分钟冷却、50m 当日 2 条；
  - `POST /api/v1/trace`：创建节点/留痕，事务内检查额度、同节点一人一条、
    5 分钟冷却和 50m 当日限制；正文最多 40 个可见字符；
  - `POST /api/v1/trace/{id}/reactions`：like / helpful / encounter，唯一关系；
  - `GET/POST /api/v1/trace/{id}/comments`：40 字评论。
- 空间节点 MVP 规则：优先 POI ID；没有 POI ID 时仅在 35m 内且同名时合并。
- 到访凭证 MVP：仅接受 `foreground_geolocation` / `moment` / `journey` 来源，
  现场定位要求 5 分钟内的到访时间。**这只是客户端声明，尚无可信服务端防伪。**

### 前端

- 原“社区”一级 Tab 改为 **留痕**，不新增一级导航。
- 真实高德地图显示空间节点标记，标记上显示该节点留痕数量。
- 定位后检索 1200m 内节点；附近列表显示节点名、距离和留痕数。
- 节点 Bottom Sheet：
  - 地点名、距离、留痕数；
  - 作者、等级、40 字正文；
  - “喜欢 / 我也遇见了 / 有帮助 / 评论”；
  - 简短评论输入。
- 当前位置发布面板：
  - 只在获得真实定位后可发布；
  - 发布前进行逆地理编码，节点使用真实地点名；
  - 40 字计数、发布后刷新节点和本地标记。
- 不使用灰色小字或黑体标题；沿用 WenKai + 系统 UI。
- 地图上不展示作者头像、点赞数、图片，维持“先看地点”的层级。

### 数据库/导航修复

- 数据库 v11 会自修复缺失的核心 store。
- `/journals` 返回按钮改为明确回到 `/records`，不依赖浏览器历史栈。

## 文件

```
backend/app/api/trace.py
backend/tests/test_trace.py
frontend/src/pages/CommunityPage.tsx
frontend/src/features/trace/trace.css
frontend/src/services/api.ts
frontend/src/types/api.ts
frontend/src/components/TabBar.tsx
```

## 验证

- 后端 50/50：创建、附近检索、节点详情、点赞、评论闭环；
- 前端 60/60、生产构建、开发 smoke、生产离线 smoke 通过；
- 留痕 API 在本地 8011 已启动并返回真实空结果（未预置假内容）。
- Service Worker 缓存升至 `routeflow-v58`。

## 未完成 / 安全边界

**当前绝不能直接公开上线。** 仍缺：

- 真实账号登录与作者身份校验；现在客户端可自报 `authorId`。
- 到访凭证服务端防伪、定位可信度、轨迹异常检测。
- 内容审核、举报、申诉、信誉、封禁、隐私检测。
- 发布额度/冷却应服务端配置中心，当前为代码常量。
- 图片 1 张及 EXIF 清理、缩略图、对象存储。
- 优选/精选、贝叶斯评分、待发现、有效曝光、作者多样性。
- 后台定位、智能随行提醒、通知权限。
- 旅行者主页、私聊、第三方账号、足迹公开设置。
- 地图聚合（当前仅节点标记，未做 48dp 视觉聚合）、视口检索；
  当前是定位附近 1200m 检索。
- 删除/编辑留痕、过期生命周期、举报。
- PostGIS/Redis/对象存储，本原型用 SQLite。
- Android/iOS 真机定位、地图与通知未验收：`MANUAL_TEST_REQUIRED`。
