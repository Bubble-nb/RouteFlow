# RouteFlow 09 — 旅行日志系统实施记录

日期：2026-11-29  
状态：**本地 MVP 已完成**；真实设备、地图导出和图片打包导出仍为人工/后续项。

## 已完成

### 数据与迁移

- IndexedDB v9 新增：
  - `travel_journals`
  - `journal_journeys`（复合主键 `[journalId, journeyId]`）
  - `journal_moments`（复合主键 `[journalId, momentId]`）
  - `journal_blocks`
- 日志只保存引用和用户编辑内容，不复制 Moment、媒体 Blob、Journey 或轨迹点。
- 工作区备份版本 4 增加日志主体、旅程关系、Moment 关系和区块；
  导入时校验来源存在，缺失来源跳过关系但保留其他日志内容。

### 草稿生成

`journalRepository.createDraft`：

- 仅接受 `ended` Journey；`recording / paused / interrupted / deleted`
  返回 `JOURNAL_SOURCE_NOT_READY`，不会伪造正式日志。
- 可跨文件夹、跨日期选择多段 Journey。
- 读取 `journey_moments`，只纳入 `saved` Moment；按 Moment ID 去重。
- 支持补充独立 Moment；同一 Moment 被多段旅程引用只计算一次。
- 按日志时区的真实日期分组；日期标题 `Day N`，不生成空白日游记。
- 每个有 accepted 轨迹点的日期生成 `journey-map` 区块；
  没有轨迹的独立 Moment 日志不会生成虚构路线。
- 标题默认单旅程用真实 Journey 标题，多旅程用“旅行日志”。
- 引言/结论留空，不调用 AI、不编造体验。

### 编辑与保存

- `/journals` 日志列表：真实封面、日期范围、旅程数、记录数、照片数、最近编辑；
  支持复制、删除；无日志空态。
- `/journals/new` 功能由列表页内素材选择流程承载：
  - 搜索、文件夹筛选、开始日期筛选；
  - 已结束 Journey 多选；
  - 可展开补充独立 Moment；
  - 固定底栏显示已选数量并生成日志。
- `/journals/:id` 编辑器：
  - 封面照片或文字封面；
  - 标题、时间范围、真实统计、来源旅程；
  - 时间轴 / 地图 / 预览三视图；
  - 日期分组、地点标题文字、Moment 说明文字、独立文字块；
  - 上移/下移、隐藏/显示、移除区块；
  - Moment 照片子集、单张移除、恢复全部照片、设为封面；
  - 添加已有 Moment、添加文字块；
  - 移除 Moment 只删除日志引用，不删除原 Moment；
  - 删除日志只删除日志自身关系与区块。
- 标题/引言/结论 700ms 防抖保存；区块文字 550ms 防抖保存；
  显示“正在保存 / 已保存到本机 / 保存失败”。
- Journal revision 乐观锁；`update` 支持 `expectedRevision` 冲突检测。
- 源 Moment 文字不被日志说明覆盖；`captionOverride` 单独存储。

### 地图与统计

- `JournalMap` 使用高德真实底图，按 Journey 稳定配色，并进一步按
  `TrackSegment` 拆线；不同旅程、不同段不会连成假路线。
- 仅绘制 `quality === accepted` 且存在 GCJ-02 `display` 坐标的点；
  单点显示点标记，不估算距离。
- 统计：
  - 旅程数、可见 Moment 数、可见照片数、有记录天数；
  - 日期范围；
  - 分段计算的有效轨迹距离（不跨 segment）；
  - 中断 gap 数；
  - 隐藏素材不进入统计、预览和导出。
- `JournalGap` 与低质量点不会被绘制成连续轨迹。
- 地图失败时编辑器保留时间轴与文字预览。

### 预览与导出

- 预览与实际导出共享“可见素材”过滤。
- 纯文字复制、Markdown 下载、JSON 下载；
- JSON 明确说明不含图片二进制与轨迹，完整恢复应使用工作区备份。
- 不提供高德底图截图导出，避免绕过地图许可/跨域限制。
- 导出前不伪造“已保存到外部设备”；只表示浏览器已触发下载/剪贴板。

### 删除与引用保护

- Journey / Moment 删除前若存在日志引用，会提示受影响日志数量。
- 删除源 Journey 后，日志显示来源缺失，其他内容保留。
- 删除源 Moment 后，对应区块显示缺失状态；用户可自行从日志移除。
- 移动/删除收藏文件夹不改变日志引用。

## 验证

- 新增 `frontend/tests/journals.test.ts` 4 个测试：
  - 已结束 Journey 生成、Moment 去重、轨迹与统计；
  - 拒绝 recording Journey、复制/删除不删除源数据；
  - 隐藏 Moment 后统计变化、说明覆盖不修改原 Moment；
  - revision 冲突。
- 前端全量 56/56、`tsc --noEmit`、生产构建通过。
- 开发 smoke 覆盖：新建日志、真实 Moment 进入时间轴、预览可见；
  生产离线 smoke 同样通过。
- 截图：`prototype/routeflow-ui-journals/`
  - `03-journals-390.png`
  - `04-journal-editor-390.png`
  - `05-journal-map-390.png`
  - `06-journal-preview-390.png`
  - `07-journal-preview-dark-390.png`
  - `08-journals-1440.png`

## 文件

```
frontend/src/pages/JournalsPage.tsx
frontend/src/pages/JournalDetailPage.tsx
frontend/src/features/journals/
  components/JournalMap.tsx
  repositories/journalRepository.ts
  services/journalDates.ts
  services/journalExport.ts
  services/journalStats.ts
  types.ts
  journals.css
  journals-editor.css
  journals-preview.css
frontend/src/database/database.ts
frontend/src/database/types.ts
frontend/src/services/workspaceBackup.ts
frontend/tests/journals.test.ts
```

## 未完成 / 已知限制

- 图片/PDF 作品导出未启用（符合“许可与能力验收后再启用”的边界）。
- Markdown 不内嵌照片；需要媒体 ZIP 时尚未实现，当前提示照片仅保存在本机。
- 地图暂未在日志页接入 07 的“轨迹任意点时间查询”交互，仅展示分段真实轨迹。
- 日期/区块采用按天分组 + 上下移动；未实现自由拖拽排序。
- 日志列表未做游标分页/懒加载；当前本地读取。
- Journey `JourneyGap` 若没有对应的 segment 边界，地图按段断线但不额外显示 gap 文本标记。
- AI 素材契约（模块 10）尚未接入；日志未自动上传。
- 多标签页使用 revision 检测保存冲突，但尚未提供完整的“另存副本”冲突面板。
- iPhone Safari / Android PWA 上的大图、长日志、剪贴板与下载需真机验证：
  `MANUAL_TEST_REQUIRED`。
