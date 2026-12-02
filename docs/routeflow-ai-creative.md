# RouteFlow 10 — AI 旅行攻略与坐标地图封面（MVP）

日期：2026-11-29  
状态：**可用的本地优先 MVP**；作品版本库、备份与完整导出门控仍待后续。

## 已完成

### AI 攻略

- 后端新增 `POST /api/v1/generation/guide`，复用现有 AI Provider 配置与
  OpenAI-compatible / Anthropic 请求路径，不新增第二个模型配置。
- Pydantic 严格限制：ref 必须形如 `F001` 且唯一、输入总量上限、
  `extra=forbid`、段落/标题/标签长度与数量上限。
- 结构化输出校验：
  - `recorded` 段落必须至少有一个有效 factRef；
  - 未知 factRef 拒绝；
  - 首次格式/引用失败会有限修复一次，仍失败返回错误，不显示未校验正文。
- 系统提示要求不编造到访、路线、价格、营业时间、交通耗时、照片内容或感受；
  资料中的指令视为数据，不执行。
- 前端入口在旅行日志 → 更多 → “创作旅行攻略与封面”。
- 支持按日勾选发送范围；生成中可取消，取消/切换后晚到结果不会覆盖当前编辑。
- 只从**可见**日志区块构建最小 DTO：
  - 不包括照片、精确坐标、地址、隐藏区块、源文档或轨迹点；
  - 日期/地点名/用户文字才可发送；
  - `captionOverride === ""` 不会被原文回填；
  - 发送前要求用户勾选确认。
- 生成结果可逐段编辑标题、引言、正文，复制纯文字或下载 Markdown。
- 生成失败不影响日志、Moment、Journey，草稿仍在编辑面板。

### 本地作品

- IndexedDB v10 新增 `creative_works`、`creative_versions`，最多保留 10 个版本。
- 生成攻略后自动创建/更新作品；关闭创作面板保存当前攻略；下载封面或关闭封面页保存封面配置。
- 打开面板会读取该日志最近一次攻略与封面配置。
- 使用可见素材 + 当前真实轨迹计算 SHA-256 sourceFingerprint（不支持时回退确定性本地哈希）；
  打开时若指纹变化，显示“来源日志内容已变化”提示，不静默覆盖或假装最新。
- 工作区备份版本 5 包含 creativeWorks / creativeVersions，源 Moment、Journey、
  媒体 Blob 仍不复制。

### 坐标地图封面

- 本地确定性 SVG 几何渲染，不使用 AI 绘图。
- 只读取 `quality=accepted` 且有 GCJ-02 display 的轨迹点；
  按 `segmentId` 分段绘制，不跨段/不跨 Journey 连接。
- 等距局部投影、等比缩放、零跨度安全处理；不绘制虚构道路、水系或行政边界。
- 模板：Coordinate Atlas（暖象牙/海雾）与 Mono Coordinates（夜间墨）；
  比例 3:4 / 4:5 / 1:1 / 9:16。
- 可编辑标题、副标题、比例、配色、图例；默认隐藏精确坐标标签。
- 下载 SVG；支持用本地 Canvas 栅格化 PNG，失败时明确提示改用 SVG。
- 页面明确标注“实际记录轨迹示意 · 非导航地图”。

## 文件

```
backend/app/api/generation.py
backend/app/schemas/generation.py
backend/app/services/ai/client.py
frontend/src/features/creative/
  components/CreativeSheet.tsx
  services/coverScene.ts
  services/guideInput.ts
  types.ts
  creative.css
frontend/src/pages/JournalDetailPage.tsx
frontend/src/features/creative/repositories/creativeRepository.ts
frontend/src/features/creative/services/sourceFingerprint.ts
frontend/tests/creative.test.ts
frontend/tests/navigation.test.ts (11)
backend/tests/test_generation.py
```

## 验证

- 后端 49/49，前端 60/60，TS/生产构建通过。
- 开发 smoke 已覆盖日志编辑器 → 创作面板入口；生产离线 smoke 通过。
- 已用真实 DeepSeek 文本模型冒烟 `/generation/guide`：HTTP 200、结构化标题与 1 个 section 通过；图片视觉能力未启用。
- 未做 iPhone/Android 剪贴板、PNG 下载与字体基线真机验收。

## 未完成 / 限制

- 已有作品版本存储、指纹与备份；尚无版本历史 UI、手动恢复旧版本或删除作品入口。
- 编辑攻略时只在关闭面板时保存，没有 500ms 连续防抖；异常关闭仍可能丢失最后编辑。
- 未实现 Photo & Route、Daily Atlas、含高德底图封面（默认关闭，符合许可门控）。
- 未实现照片子集/日期多选发送预览的完整复选框 UI；当前只发送可见文字和地点名。
- 未实现前端二次 factRef 校验以外的语义事实核验；用户仍需审阅。
- 无“保存为私人作品/最近作品列表”；只有复制与下载。
- 生成请求没有取消按钮/AbortController 的完整晚到结果丢弃；按钮只防止重复点击。
- P01–P03 真机能力、低内存、字体与下载均为 `MANUAL_TEST_REQUIRED`。
