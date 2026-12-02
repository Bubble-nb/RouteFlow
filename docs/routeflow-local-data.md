# RouteFlow 03 — 用户与本地数据系统实施记录

日期：2026-11-29
依据：`RouteFlow03用户与本地数据系统.md`（当前收到的文件在 20.6 迁移失败处结束）
状态：**本地数据基础层已落地（03 已读部分）**；未改动高德接口、路线规划和旅行执行业务语义。

## 1. 本轮完成

- 本地身份：首次启动自动创建 `LOCAL` 用户，无需登录；设置页显示本地工作空间。
- IndexedDB 升级到 v5：保留 v1–v4 数据，新增本地用户、偏好、草稿、编辑历史、应用会话、元数据、临时资源，以及 05 的 Moment 媒体 stores。
- 旧 Trip 数据迁移：v3 的裸 Trip 自动包装为 `StoredTrip { ownerId, revision, data }`，不删除旧数据。
- Repository / 存储门面：页面继续通过 `services/storage.ts` 访问数据，不直接写 IndexedDB。
- 写入队列与 revision：同一 Trip 的写入按顺序执行，每次保存 revision +1。
- 乐观锁接口：`saveTrip(trip, { expectedRevision })` 在版本不匹配时抛出 `RevisionConflictError`。
- 用户偏好：IndexedDB 持久化，启动时与 Zustand/localStorage 启动配置做时间戳对账；字段级合并。
- 草稿：导入草稿同步写入 `trip_drafts`；启动时恢复当前草稿到会话。
- 应用会话：执行页保存当前 Trip/Day/地点/滚动位置到 `app_sessions`；重新打开时恢复。
- 数据校验：保存前检查 ID 唯一性、坐标范围、时间格式、日期数组和路线引用。
- 异常恢复：启动时将残留的 `loading` 路线段恢复为 `pending`，避免永久“规划中”。
- 设置页：本地工作空间、存储空间、本地行程和数据库异常状态。
- 测试：新增本地身份、偏好合并、revision、会话、草稿和 v3→v4 迁移测试。

## 2. 技术选择

| 项 | 实现 |
| --- | --- |
| IndexedDB 封装 | 复用项目已有的 `idb` 8；没有重复引入 Dexie |
| 数据库名 | 保留既有 `routeflow`，避免改名导致旧数据不可见 |
| 数据库版本 | `5` |
| 本地身份 ID | `createId()`（`randomUUID` 不可用的 LAN HTTP 下自动降级） |
| 业务 Trip | 保持原 `Trip` 类型；数据库外层使用 `StoredTrip` |
| Settings 启动值 | localStorage 保留为轻量启动配置；IndexedDB `user_preferences` 为持久源 |
| 校验 | 手工 TypeScript Schema/关系校验，不新增第二套校验依赖 |

## 3. 数据表

`frontend/src/database/types.ts` 定义：

| Store | 内容 |
| --- | --- |
| `local_users` | 本地身份 |
| `user_preferences` | 主题、地图、动效、交通、统计、备份提醒 |
| `trips` | `StoredTrip` 包装，含 `ownerId`、`revision`、`data` |
| `trip_drafts` | 当前导入草稿 |
| `edit_history` | revision 变更记录，最多保留 30 条/旅行 |
| `app_sessions` | 当前执行会话与滚动位置 |
| `app_metadata` | ownerId、foundation 版本 |
| `temporary_assets` | 预留临时资源 |
| `history` | 既有编辑快照（继续服务撤销） |
| `journal` | 既有照片/文字记录（复制迁移到 Moment，不删除） |
| `moments` / `momentMedia` / `momentMediaBlobs` | 05 Moment 与独立媒体 Blob |

## 4. 文件

```
frontend/src/database/
  database.ts
  types.ts
  migrations/migrationRegistry.ts
frontend/src/repositories/
  userRepository.ts
  preferencesRepository.ts
  tripRepository.ts
  historyRepository.ts
  draftRepository.ts
  sessionRepository.ts
frontend/src/schemas/tripSchema.ts
frontend/src/lib/bootstrapLocalData.ts
frontend/src/services/storage.ts
```

现有的 `frontend/src/services/storage.ts` 保留为 UI 门面，所有页面继续使用它；新增的 repository 不改变路由和页面业务。

## 5. 启动与恢复流程

```
应用启动
  → bootstrapLocalData()
  → 打开/迁移 IndexedDB（v3→v5，包装旧 Trip，新增 Moment stores）
  → 确保 LOCAL 用户
  → 读取偏好；与 localStorage 时间戳对账
  → 恢复 app_session 到 execution 会话
  → 恢复 trip_draft 到导入会话
  → 将旧 journal 复制迁移为 Moment
  → 渲染 UI（最多等待 1.2s，数据库异常也不阻塞打开）
```

## 6. 自动保存与冲突

- Edit/Trip/Map/Execution 页面仍通过原 `storage.saveTrip` 自动保存。
- Repository 对同一 Trip 使用独立写入队列，较早的异步写入不会覆盖较新的写入。
- 每次成功写入 revision +1，并写入 `edit_history`；最多保留 30 条。
- 已提供 `expectedRevision` 冲突接口；编辑页通过 BroadcastChannel 接收其他标签页更新，
  显示“重新加载 / 保留当前”提示。页面尚未做字段级自动合并。

## 7. 验证

- TypeScript：PASS
- 前端单测：**44/44** PASS（含本地数据/迁移/Moment 测试）
- 生产构建：PASS（仅原有 bundle 体积提示）
- 开发 smoke：**26 项 PASS**（含 Moment 创建/时间线/详情）
- 生产离线 smoke：**27 项 PASS**
- 既有 360–1440px、五栏、地图、路书、编辑、执行回归：PASS

## 8. 本轮补齐

- BroadcastChannel + 编辑页远端更新提示（重新加载 / 保留当前）。
- Settings 完整备份：trips + preferences + Moment 元数据 + Base64 媒体；兼容旧 Trip JSON。
- 导入页“未完成导入，继续 / 丢弃”提示。
- Settings：上次备份时间、清理未完成导入草稿、数据库异常重试。
- “清空本地数据”现在会清除 Trips、Moment、照片、草稿、编辑历史、会话等，保留本地身份和偏好。
- Moment 模块细节见 `docs/routeflow-moments.md`。

## 9. 仍然未完成/限制

- 冲突处理没有字段级合并或“保留为副本”；用户可重新加载或保留当前。
- 备份是 JSON + Base64，不是 ZIP 媒体包；没有 ZIP 路径穿越等 ZIP 专属校验。
- 本地身份不写入备份；草稿/会话不写入完整备份。
- 存储清理目前是整体数据重置 + 清理导入草稿；没有按媒体/历史的分项清理。
- 规范文件仍在 20.6 迁移失败处截断；之后条款未收到，因此未凭空扩展。
- 04《智能行程规划》：用户发来的文件与 03 完全相同（MD5 一致）且同样截断，必须先收到正确文件。
