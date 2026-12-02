# 后端 API 规范

所有业务接口使用 `/api/v1` 前缀。字段使用 camelCase；坐标统一 GCJ-02；
距离单位米，耗时单位秒。

## 统一响应

成功：

```json
{
  "success": true,
  "data": {},
  "requestId": "a1b2c3d4"
}
```

失败：

```json
{
  "success": false,
  "error": {
    "code": "POI_NOT_FOUND",
    "message": "未找到匹配地点",
    "retryable": false
  },
  "requestId": "a1b2c3d4"
}
```

响应头同时返回 `X-Request-ID`。

## GET /api/v1/health

返回服务状态与配置状态，不返回 Key 本身。

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "version": "0.1.0",
    "amapConfigured": false,
    "amapSecurityConfigured": false,
    "aiConfigured": false,
    "aiVisionConfigured": false,
    "maxFileSizeMb": 20,
    "maxUploadTotalMb": 50,
    "maxUploadFiles": 10
  },
  "requestId": "…"
}
```

## 限流

业务接口按客户端 IP 使用 60 秒滑动窗口限流，默认 300 次/分钟，可通过
`RATE_LIMIT_PER_MINUTE` 调整。超限返回 HTTP 429、`Retry-After` 头，错误码为
`RATE_LIMITED`。当前为单进程内存实现；多 worker 部署需要共享限流存储。

## POST /api/v1/poi/search

请求：

```json
{
  "keyword": "钟楼",
  "city": "西安",
  "limit": 6
}
```

- `keyword` 必填，1–100 字。
- `city` 可选，建议填写。
- `limit` 1–20，默认 5。

响应（字段结构示例，不是真实 POI 数据）：

```json
{
  "success": true,
  "data": {
    "candidates": [
      {
        "poiId": "由高德返回",
        "name": "地点标准名称",
        "address": "由高德返回",
        "city": "由高德返回",
        "longitude": 0,
        "latitude": 0,
        "category": "地点类型"
      }
    ]
  },
  "requestId": "…"
}
```

坐标零值仅表示结构占位；真实值来自高德。没有候选时返回 `POI_NOT_FOUND`。

## POST /api/v1/routing/segment

请求：

```json
{
  "origin": { "longitude": 108.942344, "latitude": 34.261004 },
  "destination": { "longitude": 108.964083, "latitude": 34.218577 },
  "mode": "walking",
  "city": "西安"
}
```

- `mode`：`walking` / `cycling` / `driving` / `transit` / `unknown`。
- `transit` 必须传 `city`，否则返回 `ROUTE_CITY_REQUIRED`。
- 公交返回 `transitSegments`（walk / bus / railway 子区间）。
- 没有可用路线时返回 `ROUTE_NOT_FOUND`，不返回虚构距离/耗时。

响应：

```json
{
  "success": true,
  "data": {
    "distanceMeters": 1200,
    "durationSeconds": 900,
    "polyline": [
      { "longitude": 108.9, "latitude": 34.2, "coordinateSystem": "GCJ-02" }
    ],
    "mode": "walking",
    "status": "ready",
    "transitSegments": null
  },
  "requestId": "…"
}
```

公交的 `distanceMeters` 是步行段与公交段的分段合计，不是高德单一字段。
前端应把它作为参考里程展示，最终路线坐标来自返回的 polyline。

## POST /api/v1/extract

Phase 3/4 行程识别。`multipart/form-data`：

- `text`：可选，粘贴的文字 / Markdown。
- `city`：可选，目的地城市。
- `files`：可选，多文件：
  - `.md` / `.markdown` / `.txt`
  - `.xmind`（ZIP + content.json / content.xml）
  - `.mm`（FreeMind）
  - `.opml`
  - `.jpg` / `.jpeg` / `.png` / `.webp`

限制：最多 10 个文件，单文件 20MB，总大小 50MB，文本总长度 200,000 字符。

后端先尝试 AI 适配器（配置了 `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` 时）；
OpenAI 兼容接口和 Anthropic 均支持图片。失败或未配置时：
- 文字 / 思维导图仍由本地解析器处理；
- 只有图片时返回 `AI_REQUIRED`；
- 文字/思维导图 + 图片时本地解析并警告跳过图片。
多份资料按 Day 合并，日期/标题/时间冲突写入 `conflicts`。

响应 `data`：

```json
{
  "title": "西安三日游",
  "cities": ["西安"],
  "startDate": "2026-11-28",
  "endDate": "2026-11-29",
  "days": [
    {
      "dayNumber": 1,
      "date": "2026-11-28",
      "title": "城墙以内",
      "city": "西安",
      "stops": [
        {
          "originalName": "钟楼",
          "name": "钟楼",
          "arrivalTime": "09:00",
          "stayMinutes": 60,
          "transportToNext": "walking",
          "order": 1,
          "informationSource": "explicit",
          "notes": ""
        }
      ]
    }
  ],
  "unassignedStops": [],
  "warnings": [],
  "conflicts": [],
  "source": "local",
  "documents": [{ "name": "西安.md", "type": "markdown", "size": 512 }]
}
```

提取结果不包含坐标和 POI ID；坐标必须由前端确认页逐点调用高德 POI 搜索后写入。

## POST /api/v1/optimize

单日路线优化。仅返回候选结果，不修改/保存原始行程。

请求：

```json
{
  "stops": [
    {
      "id": "stop-1",
      "name": "钟楼",
      "longitude": 108.94703,
      "latitude": 34.25943,
      "arrivalTime": "09:00",
      "stayMinutes": 30,
      "orderLocked": false,
      "timeLocked": false,
      "required": false,
      "optional": false
    }
  ],
  "mode": "walking",
  "objective": "distance",
  "city": "西安",
  "fixedStart": true,
  "fixedEnd": true
}
```

- 2–15 个地点；只优化单日。
- `objective`：`distance` / `time`。
- `orderLocked` / `timeLocked` 与 `fixedStart` / `fixedEnd` 均固定位置。
- 成本矩阵使用高德 `v3/distance` 道路矩阵；缺失单元回退直线筛选。
- 最终原始/优化后成本使用当前交通方式的真实路线；驾车且矩阵完整时直接使用道路矩阵。
- 任何真实路线失败、约束不满足或无更优解时 `feasible`/`improved` 为 false，
  返回 reason，前端必须保留原顺序。

响应 `data`：

```json
{
  "objective": "distance",
  "mode": "walking",
  "originalOrder": [],
  "optimizedOrder": [],
  "original": { "distanceMeters": 0, "durationSeconds": 0 },
  "optimized": { "distanceMeters": 0, "durationSeconds": 0 },
  "savedDistanceMeters": 0,
  "savedDurationSeconds": 0,
  "improved": true,
  "feasible": true,
  "reason": null,
  "constraints": [],
  "warnings": [],
  "matrixSource": "road"
}
```

## GET/POST /_AmapService/{path}

JS API 2.0 的安全代理，供高德 SDK 内部调用：

- 只允许 `v3/`、`v4/`、`v5/` 前缀。
- 转发到 `https://restapi.amap.com/{path}`，追加 `jscode`。
- `v4/map/styles` 转发到 `https://webapi.amap.com`。
- 未配置安全密钥返回 `AMAP_SECURITY_NOT_CONFIGURED`。

## 错误码（已实现）

| code | 含义 | 可重试 |
| --- | --- | --- |
| `AMAP_KEY_MISSING` | 未配置 Web 服务 Key | 否 |
| `AMAP_KEY_INVALID` | Key 无效 | 否 |
| `AMAP_PERMISSION_DENIED` | Key 平台/权限不匹配 | 否 |
| `AMAP_QUOTA_EXCEEDED` | 配额用尽 | 否 |
| `AMAP_RATE_LIMITED` | 调用过于频繁 | 是 |
| `AMAP_TIMEOUT` | 高德接口超时 | 是 |
| `AMAP_UNREACHABLE` | 无法连接高德 | 是 |
| `AMAP_REQUEST_FAILED` | 高德返回业务错误 | 视情况 |
| `POI_NOT_FOUND` | 没有匹配地点 | 否 |
| `ROUTE_NOT_FOUND` | 没有可用路线 | 否 |
| `ROUTE_CITY_REQUIRED` | 公交未传城市 | 否 |
| `INVALID_MODE` | 优化未选择有效交通方式 | 否 |
| `INVALID_REQUEST` | 参数校验失败 | 否 |
| `EXTRACT_EMPTY` | 没有文本或文件 | 否 |
| `EXTRACT_NO_PLACES` | 没有识别到地点 | 否 |
| `EXTRACT_TOO_LARGE` | 文本过长 | 否 |
| `UNSUPPORTED_FILE_TYPE` | 文件格式不在支持范围 | 否 |
| `AI_REQUIRED` | 只有图片但未配置 AI | 否 |
| `AI_VISION_REQUIRED` | 只有图片但当前 AI 是文本模型 | 否 |
| `IMAGE_RECOGNITION_FAILED` | 图片识别失败 | 是 |
| `IMAGE_INVALID` | 图片内容不是 JPG/PNG/WebP | 否 |
| `MINDMAP_INVALID` | 思维导图 XML/JSON 无法解析 | 否 |
| `XMINDS_INVALID` | XMind 压缩包结构异常 | 否 |
| `XMINDS_UNSAFE` | XMind ZIP 路径/大小/压缩比异常 | 否 |
| `UNSAFE_XML` | XML 含 DOCTYPE/ENTITY 声明 | 否 |
| `FILE_TOO_LARGE` | 单文件超限 | 否 |
| `UPLOAD_TOO_LARGE` | 总上传超限 | 否 |
| `TOO_MANY_FILES` | 文件数量超限 | 否 |
| `FILE_ENCODING_UNSUPPORTED` | 文件编码无法识别 | 否 |
| `NETWORK_ERROR` | 前端无法连接后端 | 是 |

## 尚未实现

- 账号 / 同步（V1 不需要）
