# 开发计划

## 阶段状态

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| Phase 0 关键技术验证 | IMPLEMENTED / MANUAL_TEST_REQUIRED | 页面与接口已实现；Key、Android 真机待验收 |
| Phase 1 项目基础架构 | TESTED | 类型检查、单测、构建、前后端启动、代理链路均通过 |
| Phase 2 基础手动路书 | IMPLEMENTED（首页/路书 + 手动新建/加地点/加日期/自动保存） | |
| Phase 3 Markdown / 文本识别 | IMPLEMENTED / TESTED | 本地解析 + AI 适配器 + 确认页 + 批量 POI |
| Phase 4 图片 / 思维导图识别 | TODO | |
| Phase 5 完整行程编辑 | IMPLEMENTED（编辑页 / 拖拽 / 撤销 / 锁定 / 跨日 / 区间失效） | |
| Phase 6 智能路线优化 | IMPLEMENTED / TESTED | 道路矩阵 + NN/2opt + 约束 + 对比/应用 |
| Phase 7 旅行执行模式 | TODO | |
| Phase 8 历史行程 / PWA | TODO | |
| Phase 9 完整测试与交付 | TODO | |

## Phase 0 任务

- [x] 阅读高德 JS API / Web Service / URI API 文档
- [x] 确认申请方式与主要限制
- [x] 最小地图验证页
- [x] POI 搜索接口与页面
- [x] 步行 / 驾车 / 公交 / 骑行路径接口
- [x] URI 唤起测试入口
- [x] 用真实 Key 跑通地图、POI、四种路径
- [ ] Android 真机测试 App 唤起
- [ ] Android 真机测试原生定位与手机朝向
- [ ] 记录已验证接口与测试环境（`docs/phase0-verification.md`）

验收：

- 高德地图真实加载
- POI 返回真实地点
- 路径返回真实路线
- Android 能唤起高德 App
- 原生定位与朝向经过真机验证

## Phase 1 任务

- [x] React + TypeScript + Vite
- [x] FastAPI
- [x] Tailwind CSS
- [x] 前端路由
- [x] Zustand
- [x] 统一数据类型
- [x] Pydantic 模型
- [x] IndexedDB
- [x] API 请求服务
- [x] 测试工具
- [x] 环境变量示例
- [x] README 与 AGENTS.md

验收：

- 前后端正常启动
- 健康检查接口可访问
- 前端能通过 Vite 代理调用后端
- 数据模型校验通过
- 能保存和读取测试旅行计划
- 类型检查与基础测试通过

以上均已自动化验证；真实 Key 相关项归入 Phase 0。

## Phase 2 任务

- [x] 首页
- [x] 示例行程（真实 POI / 真实坐标）
- [x] 每日地图 / 真实路线 / 数字站点
- [x] 地点列表与地图联动
- [x] 高德 URI 构造
- [x] 导入面板（按确认的设计）
- [x] 手动新建旅行 / 添加日期 / 添加地点
- [x] 添加地点/日期后的自动保存
- [ ] 拖拽排序 / 撤销 / 锁定（Phase 5）
- [ ] 执行模式（Phase 7）
- [ ] 真实导航按钮（Phase 7）

## 后续阶段

按 `docs/requirements.md` 第 9 节顺序推进。每个阶段结束必须：

1. 运行类型检查。
2. 运行单元测试与相关集成测试。
3. 更新 `docs/progress.md`。
4. 输出阶段报告（模板见 `AGENTS.md`）。
