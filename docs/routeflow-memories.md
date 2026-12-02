# RouteFlow 06 — 旅行回忆与 Moment 时间轴实施记录

日期：2026-11-29
状态：MVP 已落地；复用 05 Moment，不复制 Moment 或媒体 Blob。

## 已完成

- IndexedDB v6 新增 `memory_collections`、`memory_collection_items`，
  含合集、成员唯一关系和迁移。
- 新增 `/memories` 页面（仍为五栏内二级页面，不新增底部 Tab）：
  - 按 `occurredAt` 倒序及日期分组的时间轴；
  - 照片墙；
  - 回忆合集；
  - 搜索关键词、按旅行筛选；
  - 记录数 / 照片数 / 天数 / 地点数统计；
  - GCJ-02 与 WGS84 地点的回忆地图（WGS84 只用于显示转换，原坐标保留）；
  - Moment 详情、编辑、删除撤销；合集内批量选择记录加入。
- Records 空状态保留“一张照片、一句话……”并使用 Ma Shan Zheng 手写字体子集，
  不再使用黑体。
- 删除 Moment 会同步清理合集关系和媒体。
- 合集详情支持重命名、删除合集（Moment 保留）、从成员照片设置封面；
- 时间轴增加日期快速跳转。
- 测试：合集创建/引用/删除；Moment 删除清理关系。

## 文件

```
frontend/src/features/memories/
  components/MemoryMap.tsx
  repositories/memoryCollectionRepository.ts
  memories.css
frontend/src/pages/MemoriesPage.tsx
frontend/public/fonts/ma-shan-zheng-handwriting.woff2
```

## 截图

- `prototype/routeflow-ui-moments/04-memories-timeline-390.png`
- `prototype/routeflow-ui-moments/05-memories-collections-390.png`

## 尚未完成

- 合集拖拽排序。
- 跨日期/地点范围的完整筛选面板、批量修改旅行关联和批量删除。
- 合集与合集成员已写入工作区 JSON 备份（与 Moment/媒体一起导出与恢复）。
- 地图聚合、缩放级锚点聚合和大量照片性能尚未做真实数据压测。
