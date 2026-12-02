# RouteFlow 05 — Moment / 随时记录实施记录

日期：2026-11-29
依据：`RouteFlow_05_Moment_实现细节.md`（V1.0）
状态：**MVP 已落地**；只使用 IndexedDB，不新增 Moment 后端接口；不修改 Stop 状态、路线顺序或 RouteSegment。

## 1. 已完成

- 数据模型：`Moment`、`MomentLocation`、`MomentMedia`、`MomentMediaBlobRecord`。
- IndexedDB v5 新增：`moments`、`momentMedia`、`momentMediaBlobs`；媒体 Blob 不嵌入 Moment JSON。
- 自动迁移旧 `journal` 记录为 Moment（复制，不删除原 journal），保留文字、照片、时间、旅行和位置快照。
- 快速记录：点击相机/相册、多图、文字、发生时间、地点、旅行/日期/地点关联。
- 文本自动保存草稿（约 520ms 防抖）；关闭面板时冲刷草稿；草稿在时间线中显示并可继续编辑。
- 照片：JPEG/PNG/WebP；实际解码校验、单图/总量限制、缩略图、原图 Blob、对象 URL 生命周期清理、存储配额错误提示。
- 一次性定位：仅在用户点击后请求；坐标保留 `WGS84` 与来源；拒绝定位不影响保存。
- 地图选点：复用现有高德地图，返回 `GCJ-02` + `user_map_selection`。
- 时间：区分 `createdAt` 与 `occurredAt`；用户修改后标记 `user_edited`。
- 关联：Trip / Day / Stop 可选；执行页/地点入口可显式关联 Stop；删除 Trip、Day、Stop 时解除关联但保留 Moment。
- 时间线：按 `occurredAt` 倒序、按日期分组；文字卡、照片卡、旅行关联；旅行过滤参数 `?tripId=`。
- 详情：原图、文字、时间、位置、关联、编辑和删除；删除后 6 秒内可撤销并恢复媒体。
- 入口：记录 Tab、Home 相机、Trip 顶部相机/菜单、Execution 顶部相机与“记录此处 Moment”。
- 备份：完整工作区 JSON 备份包含 Moment 元数据和 Base64 媒体；导入支持旧 Trip JSON。
- 测试：Moment 服务/仓储/关联清理测试，以及真实页面 E2E 的“创建 Moment → 时间线 → 详情”。

## 2. 新增文件

```
frontend/src/features/moments/
  components/MomentComposer.tsx
  components/MomentDetailSheet.tsx
  components/MomentImage.tsx
  components/MomentLocationPicker.tsx
  repositories/momentRepository.ts
  repositories/momentMediaRepository.ts
  services/momentService.ts
  services/momentLocationService.ts
  services/momentMigration.ts
  schemas/momentSchema.ts
  utils/image.ts
  errors.ts
  moments.css
frontend/src/services/workspaceBackup.ts
frontend/src/services/dataEvents.ts
frontend/src/lib/useRemoteDataChange.ts
frontend/tests/moments.test.ts
scripts/screenshot-moments.mjs
```

## 3. 截图

- `prototype/routeflow-ui-moments/01-timeline-390.png`
- `prototype/routeflow-ui-moments/02-composer-390.png`
- `prototype/routeflow-ui-moments/03-timeline-1440.png`
- 入口页面：`prototype/routeflow-ui-ultra/02-journeys-390.png`（Home 相机）、
  `06-trip-390.png`、`07-execute-390.png`。

## 4. 验证

- TypeScript：PASS
- 前端测试：**44/44**（新增 Moment 3 项）
- 后端测试：**41/41**（后端未改）
- 开发 smoke：**26 项 PASS**（含 Moment 创建/时间线/详情）
- 生产离线 smoke：**27 项 PASS**
- 构建：PASS（沿用既有 bundle 体积提示）

## 5. 仍然未做的部分

- Moment 备份目前是**单一 JSON + Base64**，不是规范推荐的 ZIP 媒体包；导入做了类型/关联校验，
  但尚未实现 ZIP 路径穿越等 ZIP 专属安全校验。
- Moment 地图 Marker 图层尚未加入 TripMap；不影响 Moment 本身。
- 详情页当前使用 Sheet，而不是独立的 `/moments/:id` 路由。
- 图片顺序可保持选择顺序，但没有拖拽重排 UI；没有 EXIF 读取（MVP 允许）。
- 相机、相册、真实 IndexedDB 配额、iPhone/Android 真机与 PWA 仍需 `MANUAL_TEST_REQUIRED`。
- 04《智能行程规划》未实现：用户提供的 04 文件与 03 完全一致（MD5 相同）并在 20.6 截断，
  需要重新发送正确文件。
