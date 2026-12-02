# RouteFlow 08 — 地点收藏与旅程收藏录实施记录

日期：2026-11-29  
状态：**核心流程已落地**（数据、页面、选择器、批量移动、地图/时间轴、删除保护、备份）。  
SavedPlace 地点书签按规范属于可选建议，本版未启用；不伪造到访时间或地点。

## 已完成

### 数据与迁移

- IndexedDB v8 新增统一 `folders` store（`PLACE_COLLECTION` / `JOURNEY_COLLECTION`），
  含 `by-owner-type`、`by-owner-type-sort` 索引。
- 初始化时为本地工作空间补建“默认收藏”“默认旅程”，默认目录不可删除。
- 旧 `journey_folders` 数据复制到统一 folders，并保留 Journey 的原目录 ID。
- 旧 Moment 自动补默认地点目录 `folderId`；旧 Journey 的无效目录回退默认旅程。
- Moment 增加 `by-folderId`、`by-folder-occurredAt`；Journey 增加
  `by-folder-startedAt` 索引。
- 工作区备份版本 4 导出/恢复 folders；旧备份没有目录时回退默认目录。

### Repository

`folderRepository` 提供：

- 默认目录解析 / 创建；`resolveTarget(type, requestedId)` 按
  “明确选择 → 最近成功使用 → 默认目录”回退，绝不跨类型。
- 列表、创建、重命名；同类型规范化重名校验；默认目录删除保护。
- 删除自定义目录：Moment 或 Journey 迁入对应默认目录，照片、轨迹、记录不删除。
- 排序：上移/下移写入 `sortOrder`。
- 最近使用：`app_metadata` 分开保存地点/旅程最近目录；批量整理不改变偏好。
- 批量移动：`moveMoments` / `moveJourneys` 校验目标类型；活动 Journey 不迁移。

### Moment / Journey 接入

- Moment 新建默认进入最近或默认地点目录；显式选择目录会随草稿自动保存。
- Moment 编辑可更改地点目录。
- Journey 结束保存后会打开摘要，可在“收藏到”选择器里移动到其他旅程目录；
  新建 Journey 使用默认旅程目录，不用“最近地点目录”污染旅程分类。
- Moment / Journey 删除时若被旅行日志引用，会提示受影响日志数量；原始数据不会被静默级联。

### 页面

- `/collections`：地点收藏 / 旅程收藏录分段；文件夹卡片、真实计数、搜索、
  新建、重命名、删除、非拖拽的上下排序。
- 文件夹详情：
  - 搜索记录/地点或旅程名称；
  - 地点支持列表 / 时间轴 / 地图三视图；地图复用 06 `MemoryMap`；
  - Journey 文件夹只显示未删除的已结束旅程；
  - 单条“移动到…”选择器 + 批量选择移动；
  - 删除确认显示现场计数和迁入的默认目录名称。
- `FolderPickerSheet`：统一玻璃底部抽屉，按最近使用 / 默认 / 其他分组，
  支持在 Moment 或 Journey 流程内新建目录；类型固定，不显示另一类目录。
- 旅行回忆页右上角新增收藏入口；记录页头新增旅行日志入口。

### 安全与真实数据

- 不复制 Moment、媒体 Blob、Journey 或轨迹，只保存 `folderId` 引用。
- 所有计数、地图锚点、时间轴来自 IndexedDB 当前记录。
- 删除自定义目录只做归属迁移；默认目录不能删除或跨类型移动。
- 没有自动上传、账号、云同步或社区。

## 验证

- 前端单元测试 56/56，覆盖默认目录唯一、重名保护、删除迁移、批量移动、
  跨类型拒绝、最近目录独立、Moment 显式归档。
- `tsc --noEmit`、`vite build`、开发 smoke、生产离线 smoke 通过。
- 截图：`prototype/routeflow-ui-journals/01-collections-390.png`、
  `02-collections-folder-390.png`。

## 文件

```
frontend/src/pages/CollectionsPage.tsx
frontend/src/features/collections/
  components/FolderPickerSheet.tsx
  repositories/folderRepository.ts
  collections.css
frontend/src/database/database.ts
frontend/src/database/types.ts
frontend/src/features/moments/services/momentService.ts
frontend/src/features/moments/components/MomentComposer.tsx
frontend/src/pages/JourneyPage.tsx
frontend/tests/folders.test.ts
```

## 未实现 / 后续

- `SavedPlace` 计划地点书签（08 中标注为“建议增加”，不是本版阻塞项）；
  未把计划地点伪装成到访记录。
- 文件夹拖拽排序：当前提供可访问的上移/下移替代。
- 地点文件夹的游标分页（当前一次读取并本地过滤；数据量增大后需补分页）。
- Journey 卡片尚未展示从轨迹计算的时长/距离缩略统计。
- 文件夹批量删除：目录内删除仍通过 Moment / Journey 所属模块完成，避免误删源对象。
- 真机大字体、读屏和大量记录压力测试：`MANUAL_TEST_REQUIRED`。
