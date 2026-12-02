# 验收测试清单

## Phase 0 自动化 / 半自动

| 项 | 方法 | 期望 |
| --- | --- | --- |
| 后端启动 | `uvicorn app.main:app --port 8000` | 无报错 |
| 健康检查 | `GET /api/v1/health` | `success:true`，含 `requestId` |
| 前端启动 | `npm run dev -- --host` | 5180 可访问 |
| 代理链路 | `GET http://127.0.0.1:5180/api/v1/health` | 返回后端 JSON |
| 字体 | `GET /wenkai/wenkai.css` | 200 |

## Phase 0 真实 Key / 真机（人工）

在 `docs/phase0-verification.md` 中记录。

1. 打开 `/phase0`，地图真实加载（非空白、非示意）。
2. POI 搜索“钟楼 / 西安”返回真实地点与 POI ID。
3. 选择起点、终点，分别规划步行、骑行、驾车、公交：
   - 返回真实距离与耗时；
   - 地图绘制真实道路 polyline；
   - 公交返回子区间。
4. 生成 URI，用 Android 真机点击：
   - 高德 App 被唤起；
   - 目标地点正确；
   - 高德能获取当前位置；
   - 原地旋转手机，支持朝向的模式下方向随手机变化；
   - 开始步行后位置持续更新；
   - 返回网页后，页面状态不丢。
5. 记录设备、系统、浏览器、高德 App 版本、网络、限制。

## Phase 0 失败处理

- Key 无效 / 配额不足：记录错误码，不绕过。
- 微信 / QQ 内置浏览器无法唤起：换 Android Chrome。
- 高德 App 未安装或浏览器禁止唤起：记录为已知限制。
- 设备无传感器或权限拒绝：记录限制，不用模拟数据通过。
- URI 无法直接进入朝向跟随：记录操作步骤，不承诺网页能强制控制。

## Phase 1 自动化

```bat
cd backend
.venv\Scripts\python -m pytest

cd frontend
npm run typecheck
npm test
npm run build
```

当前：后端 41 通过；前端 36 通过；类型检查与生产构建通过。

覆盖：

- 高德 polyline 解析、空路线、骑行 `data.paths`、公交分段
- Pydantic camelCase 别名与 GCJ-02 默认值
- 健康检查 envelope 与 requestId
- 导航 URI 的 mode / callnative / coordinate / 编码
- IndexedDB 保存、读取、列表、删除

## Phase 9 E2E 状态

- 核心 smoke：PASS。360/375/390/412/430/768/1024/1440px、V1.1 五栏导航、
  宽屏手机壳、地图 Tab、新建 Tab、历史 Tab、设置 Tab、路书、编辑日期/
  上下移动、刷新后撤销、路线区间持久化、执行、滚动恢复和 LAN HTTP 非安全上下文。
- 字体断言：PASS（中文计算字体包含 WenKai；页面大标题 weight 400；无负字距）。
- 场景 A（Markdown → 确认 → 路线 → 编辑 → 保存）：导入后端有测试；完整 UI
  到确认页尚无自动化断言，待补。
- 场景 B（图片 → 地点 → 歧义 → 路书）：REQUIRES_VISION_MODEL，当前部署未通过。
- 场景 C（XMind → 多日路线）：解析器有自动化测试；完整 UI E2E 待补。
- 场景 D（优化 → 锁定 → 比较）：优化器与 API 有测试；完整 UI E2E 待补。
- 场景 E（执行 → 导航 → 返回 → 到达）：网页状态流 PASS；真实高德 App 待 Android / iOS。
- 场景 F（离线 → 查看 → 修改进度）：production preview 下 app shell、本地行程、
  执行页 PASS；Android / iOS 安装与真机断网待测。
