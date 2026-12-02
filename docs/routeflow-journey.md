# RouteFlow 07 — 循游 Journey 实施记录

日期：2026-11-29
状态：前台记录 MVP 已落地；不新增后端轨迹上传接口。

## 已完成

- IndexedDB v7 新增：`journeys`、`track_points`、`track_segments`、`journey_gaps`、
  `journey_moments`、`journey_checkpoints`、`journey_folders`。
- `/journey` 前台记录页：
  - 用户主动点击后才请求定位；拒绝/超时不会生成假起点；
  - 开始、暂停、继续、结束并保存；
  - `watchPosition` 前台采样，约 1.8s 接受节流，过期/低精度样本拒绝；
  - 原始 WGS84 点与显示 GCJ-02 点分离，不覆盖原始点；
  - 地图绘制真实有效点连线，不连接缺失区间、不路径吸附、不补规划路线；
  - 实时有效距离、记录点、总历时；
  - 页面隐藏停止采样并标记中断；刷新后 active journey 恢复为 interrupted，
    必须由用户继续或结束；
  - 单条活动旅程检查；默认“我的旅程”档案夹；
  - 已结束旅程列表、轨迹回看，以及软删除（Moment 保留）；
  - 点击轨迹任意连续段：返回实际采样或明确标注“约”的插值时间、观测区间和距离；
  - 轨迹时间抽屉内展示点击点附近的照片 Moment 网格。
- 入口：Explore 地图右侧“循游”按钮；Memories 页面顶部循游按钮。
- 测试：Repository 启动/活动旅程唯一/追加点/结束。

## 文件

```
frontend/src/features/journey/
  components/JourneyMap.tsx
  repositories/journeyRepository.ts
  services/geo.ts
  journey.css
frontend/src/pages/JourneyPage.tsx
```

## 截图

- `prototype/routeflow-ui-moments/06-journey-start-390.png`

## 尚未完成

- 静止检测为简化版：连续有效样本在 30m 半径内 30 分钟提醒、提醒后 60 分钟自动结束；
  尚未实现规范的 2 分钟窗口/复杂漂移分类。
- 多次经过的完整候选列表、显式 gap 记录与超出 45m 的查询策略。
- 蓝点专属入口仍待地图 Marker 交互接入（当前使用面板中的“记录此刻”）。
- 自定义旅程文件夹移动、重命名、恢复/永久清理（当前仅默认文件夹）。
- Journey/track/文件夹已写入 JSON 工作区备份；导入冲突目前是跳过而不是完整 ID 重映射。
- 跨标签页租约、Web Locks、真实后台/锁屏持续定位（Web/PWA 本身不承诺）。
- 真机定位、轨迹质量、内存、地面真实性、GPS 漂移、室内与驾车场景需
  `MANUAL_TEST_REQUIRED`；当前启动页只在无定位的桌面截图验证，不能宣称真机通过。
