# RouteFlow 11 — 高德地图互联与城市路书适配

日期：2026-11-29  
状态：基础逐站导航已存在并完成契约收口；MCP 专属地图/城市路书 **保持关闭**，
等待真实 Key、工具 Schema、许可、隐私与双端证据。

## 已完成

### 导航 URI（11-A）

- `buildAmapNavigationUrl` 收口到官方已验证参数：
  `from / to / mode / src / callnative`。
- **移除未验证的 `coordinate` 参数**；RouteFlow 内部坐标统一 GCJ-02。
- 支持：
  - 移动端省略起点，由高德使用当前位置；
  - 显式 GCJ-02 起点；
  - `native=false` 生成 H5（`callnative=0`）；
  - `requireOrigin` 供桌面端强制要求起点。
- 名称包含逗号/换行时省略名称，避免改变 URI 字段语义。
- 非有限数值、经纬度范围、`unknown` 交通方式均拒绝。
- 四种交通方式映射：walk / ride / car / bus。
- 单元测试覆盖模式映射、官方参数、explicit origin、H5 与桌面起点要求。
- 执行页继续使用官方 HTTPS URI 交接；不会读取高德内部定位、朝向或账号状态。

### 执行与检查点（已有能力核对）

- `pending → en_route → visited / skipped` 状态由用户主动确认；
- 打开高德前写入本地执行会话检查点；返回后按本地状态恢复当前站与滚动位置；
- 页面失焦不会自动标记到达，未知时段不会补画 Journey 轨迹。

### 能力门控

- 新增 `GET /api/v1/amap/capabilities`，返回非敏感能力状态：
  - `uriNavigation: true`（文档已核对，真机仍 MANUAL）；
  - `personalMapLink: false`；
  - `cityRoadbookTemplate: false`；
  - update/readback false。
- `POST /api/v1/amap/personal-map` 当前固定返回
  `CAPABILITY_DISABLED`，不调用任何未经核验的远程接口，不猜测 MCP 工具名或输入字段。
- 没有在前端显示无法执行的假“导入城市路书”按钮。

## 关键边界

- 高德官方 MCP 专属地图能力已阅读文档，但没有真实 MCP Key、`tools/list`
  Schema、授权/许可和双端实际链接证据；因此不实现猜测式 adapter。
- 即使专属地图生成成功，也不等于已保存到用户高德账户；RouteFlow 不会声称
  “已创建城市路书”或双向同步。
- 不抓取 Cookie、不逆向私有接口、不把 Key 放进 VITE 或前端日志。
- 地图链接可能含访问凭证，未来实现必须按私人数据处理，不写日志、不缓存响应。

## 文件

```
frontend/src/services/navigation.ts
frontend/src/pages/ExecutionPage.tsx
frontend/tests/navigation.test.ts
backend/app/api/amap_integration.py
backend/app/main.py
```

## 验证

- 前端 58/58，后端 49/49，构建通过。
- 执行页导航入口与返回状态逻辑由现有 smoke 覆盖；
  高德 App 实际唤端、H5、四模式在 Android/iPhone 上仍是 `MANUAL_TEST_REQUIRED`。
- 官方 URI 文档参数已按 11 §6 收口；真实 App 行为无法由无头 Chrome 证明。

## 未完成

- MCP 专属地图/城市路书的真实适配器、Key、工具契约、限流与幂等；
- `amap_exports` IndexedDB 导出记录、fingerprint、stale 提示；
- 专属地图导入 UI（能力未通过前不显示）；
- 桌面端显式起点选择 UI；
- 真机矩阵：Android Chrome/PWA、iPhone Safari/PWA、安装/未安装、返回、
  BFCache、Journey 中断衔接。
