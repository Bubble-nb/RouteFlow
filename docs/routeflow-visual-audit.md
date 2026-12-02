# RouteFlow 视觉审查报告

日期：2026-11-29
基准：RouteFlow Apple-Inspired Liquid Glass Spec + Ultra Clear Liquid Glass 第三版
说明：Apple Developer HIG 页面的逐页抓取在当前网络环境被拦截；本报告参照官方可访问的
设计原则与用户提供的第三版材质参数，**不声称做过 Apple 官网页面的逐像素对照**。

相关截图：

- 改造前：`prototype/rf-shots/rf-explore.png`（旧 RouteFlow 外壳）
- 第一版：`prototype/routeflow-ui-first/01-explore-390.png`（常规磨砂白玻璃；旧外壳品牌字标，现已统一为 RouteFlow）
- 最终：`prototype/routeflow-ui-ultra/01-explore-390.png`（Ultra Clear）
- 对比：`prototype/routeflow-ui-ultra/16-explore-before-after-390.png`、
  `17-tabbar-before-after-390.png`

## 1. 探索地图

- Apple 参考来源：Apple HIG — Materials、Maps、Search、Layout、Typography。
- 改造前截图：`prototype/rf-shots/rf-explore.png`
- 第一版截图：`prototype/routeflow-ui-first/01-explore-390.png`（旧外壳字标；当前统一 RouteFlow）
- 最终截图：`prototype/routeflow-ui-ultra/01-explore-390.png`（390）；
  `10-explore-1440.png`（1440）；暗色 `routeflow-ui-ultra-dark/01-explore-390.png`。
- Typography 检查：品牌与地图说明层级清楚；文楷 display + 系统 sans 正文；不使用 700 粗黑标题；
  署名使用系统 sans 400、10.5–11px、0.02em 字距。
- Whitespace & Grid 检查：地图铺满；顶部只保留品牌/城市和搜索；底部信息面板只保留
  一条主提示，已移除「11 个已收藏地点…」小字；不再有大白卡占据下半屏。
- Visual Hierarchy 检查：地图 > 搜索/定位 > 底部摘要 > Tab；蓝色仅用于定位、搜索
  选中和主信息；没有满屏蓝色块。
- Component Proportion 检查：搜索 54px 高、圆角 16；定位 50px 圆；Tab 58px 高；
  组件比例与触控尺寸合理。
- Materials 检查：搜索/信息面板为 Light Glass（0.16/0.19 白色填充、4px blur）；
  定位为 Clear Glass（约 0.1、2px blur）；地图道路在玻璃后可见。
- Motion & Feedback 检查：搜索 focus-within 蓝边；定位按压缩放；Tab 颜色 180ms；
  reduced-motion 关闭过渡。
- 仍存在的差距：地图供应商的 POI 图标与字号不可控；高德图形角标已按用户要求从
  所有地图页移除，改为 `MapAttribution` 文字署名（唯一保留的小号合规文字），
  正式商用需再核对授权要求。
- 最终是否通过：**通过**。

## 2. 底部 Tab 导航

- Apple 参考来源：Apple HIG — Tab bars、Materials、Color、Motion。
- 最终截图：`prototype/routeflow-ui-ultra/18-tabbar-map-detail-390.png`、
  `17-tabbar-before-after-390.png`。
- Typography：12px 文楷标签，英文品牌系统 sans；选中仅换品牌蓝，保持 400 字重。
- Whitespace & Grid：五个入口等分，顺序不变；不再使用厚重白色胶囊。
- Visual Hierarchy：当前 Tab 通过颜色区分；记录入口保留原点击行为，是轻玻璃盘，
  不是蓝色实心球。
- Component Proportion：容器 58px 高；中间操作 38px 玻璃盘，不压过其他导航。
- Materials：Clear Glass 0.075/0.018/0.055，2px blur；白色边框 0.57；顶部 1px 高光；
  地图／页面背景清晰透出。
- Motion & Feedback：颜色和图标 180ms；按压反馈由现有交互层保留；reduced-motion 处理。
- 仍存在的差距：在纯浅色页面上玻璃的体感主要来自边缘高光，背景透射对比不如地图页明显。
- 最终是否通过：**通过**。

## 3. 我的

- Apple 参考来源：Apple HIG — Layout、Typography、Lists & Tables。
- 改造前：`prototype/rf-shots/rf-profile.png`（旧外壳）；最终：
  `prototype/routeflow-ui-ultra/05-profile-390.png`、`12-profile-1440.png`。
- Typography：标题文楷 400，分区标题文楷 400，正文/统计系统 sans 400；不再大面积粗体；
  已移除装饰签名。
- Whitespace & Grid：移动端 20px 边距；桌面 780px 阅读宽度，居中；没有放大手机壳。
- Visual Hierarchy：品牌 → 身份 → 统计 → 足迹/徽章 → 入口列表。
- Component Proportion：统计四等分；徽章与列表卡片比例协调；图标按钮 44px。
- Materials：内容卡保持实色 Surface；只有齿轮按钮和桌面 rail 使用玻璃；没有把
  所有卡都玻璃化。
- Motion & Feedback：页面 220ms fade；图标按钮 hover/active；reduced-motion 处理。
- 仍存在的差距：数据只有 1 条旅程，空区域较多；这是内容量导致，不是布局错误。
- 最终是否通过：**通过**。

## 4. 社区

- Apple 参考来源：Apple HIG — Empty States、Typography、Cards。
- 最终：`prototype/routeflow-ui-ultra/04-community-390.png`、`14-community-1440.png`。
- Typography：文楷标题 400；空状态标题与说明层级清楚；已移除小副标题和状态 chip，
  没有粗黑大标题堆积。
- Whitespace & Grid：740px 空状态卡；桌面居中；移动端 20px 边距。
- Visual Hierarchy：品牌 → 标题 → 空状态卡 → 主行动。
- Component Proportion：卡片圆角 20；主按钮高度 44；图标 40。
- Materials：空状态卡为实色；没有把空状态做成漂浮玻璃，避免视觉噪声。
- Motion & Feedback：按钮按下态与页面 fade 保留。
- 仍存在的差距：本地版暂无社区内容，页面本质上是空状态；未伪造内容。
- 最终是否通过：**通过**。

## 5. 记录

- Apple 参考来源：Apple HIG — Empty States、Typography、Photos。
- 最终：`prototype/routeflow-ui-ultra/03-records-390.png`。
- Typography：标题、空状态标题、句子「一张照片、一句话，都会成为以后回来的路。」
  与「开始记录」按钮均为霞鹜文楷 400；句子使用正常对比度，不是灰色小字。
- Whitespace & Grid：空状态居中，照片/一句话/按钮形成单一阅读路径。
- Visual Hierarchy：记录标题 → 相机 → 空状态句 → 主行动。
- Component Proportion：相机图标 40；按钮 44 高；底部 Tab 58。
- Materials：空状态为实色内容区，Tab 为 Ultra Clear；没有多余玻璃嵌套。
- Motion & Feedback：按钮按压、记录 Sheet、Tab 选中态保留；reduced-motion 处理。
- 仍存在的差距：真实照片记录的真机导入/显示性能待人工验收。
- 最终是否通过：**通过**。

## 6. 旅程 / 行程

- Apple 参考来源：Apple HIG — Layout、Typography、Maps、Lists。
- 最终：`prototype/routeflow-ui-ultra/02-journeys-390.png`、`11-journeys-1440.png`；
  暗色 `routeflow-ui-ultra-dark/02-journeys-390.png`。
- Typography：品牌 0.06em；页面标题文楷 400；卡标题文楷 400；正文系统 sans 0.01em。
- Whitespace & Grid：移动端单列；桌面 1060px 双列（当前行程 + 历史/最近），
  不再是大号手机列。
- Visual Hierarchy：品牌/日期 → 行程标题 → 当前行程卡 → 历史。
- Component Proportion：卡片圆角 20；迷你路线卡与底部信息比例稳定；FAB 为轻玻璃。
- Materials：内容卡实色；搜索/筛选按钮、FAB 为 Interactive Glass；没有把卡片变玻璃。
- Motion & Feedback：FAB 按压缩放；卡按压/悬浮反馈保留；reduced-motion 处理。
- 仍存在的差距：只有一条旅程时，双列右侧仍会有留白；属于数据密度问题。
- 最终是否通过：**通过**。

## 7. 路书详情 / 地图

- Apple 参考来源：Apple HIG — Maps、Toolbars、Materials、Sheets。
- 改造前：`prototype/rf-shots/rf-explore.png` 不适用于路书；第一版
  `prototype/routeflow-ui-first/06-trip-390.png`；最终：
  `prototype/routeflow-ui-ultra/06-trip-390.png`、`13-trip-1440.png`；
  暗色 `routeflow-ui-ultra-dark/06-trip-390.png`。
- Typography：地图工具条文楷 400；Day 标签系统 12.5px；停靠点名称文楷 400；
  行程时间系统 sans 13px；无粗黑堆叠。
- Whitespace & Grid：移动端地图 + 底部内容 Sheet；桌面地图 + 400px 右侧行程列表；
  顶部工具条和 Day 胶囊不遮挡路线主体。
- Visual Hierarchy：地图 → Day 选择 → 当前路线 → 停靠点列表 → 底部主行动。
- Component Proportion：工具条 50px；Day 胶囊 40px；Sheet 圆角 30；
  按钮和停靠点比例统一。
- Materials：顶部工具条和 Day 胶囊为 Clear Glass（2px blur）；Sheet 为内容实色
  表面（保留可读性）；地图可清楚看到玻璃后道路。
- Motion & Feedback：Day 液态选中；Sheet 拖拽；返回/设置按钮焦点态；reduced-motion。
- 仍存在的差距：停靠点密集时地图标记会叠在一起；这是地图数据密度问题；
  高德供应商的招牌/POI 视觉仍不可控。
- 最终是否通过：**通过**。

## 8. 旅行执行

- Apple 参考来源：Apple HIG — Typography、Buttons、Progress、Materials。
- 最终：`prototype/routeflow-ui-ultra/07-execute-390.png`；
  暗色 `routeflow-ui-ultra-dark/07-execute-390.png`。
- Typography：页面标题文楷 400；站点名文楷 400；说明系统 sans 400；不靠粗黑撑层级。
- Whitespace & Grid：单列，信息密度适合执行场景；行动按钮为唯一主操作。
- Visual Hierarchy：Day/进度 → 当前站点卡 → 导航主按钮 → 今日全部行程。
- Component Proportion：主按钮 54px 高；次级按钮 48px；进度条 4px；图标与文字比例一致。
- Materials：执行页没有地图透射需求；保持实色内容卡；只让返回按钮使用玻璃。
  暗色主按钮修正为品牌蓝 + 白字，不再使用旧的灰蓝褪色。
- Motion & Feedback：标记/跳过/恢复状态变化；进度条过渡；reduced-motion。
- 仍存在的差距：真实设备上的高德 URI 唤起、权限、原生导航需真机验证。
- 最终是否通过：**通过**。

## 9. 次级 /map

- 最终：`prototype/routeflow-ui-ultra/19-map-390.png`、`20-map-1440.png`。
- 顶栏/Day 切换为 Clear Glass，底部信息面板为 Light Glass；桌面改为全宽地图 +
  右下 380px 面板，不再是 430px 手机壳居中。
- 仍存在的差距：该页面是保留的次级入口，没有一级 TabBar；返回依赖浏览器/进入入口。
- 最终是否通过：**通过**。

## 10. 导入 / 设置 / 识别确认 / 优化

- Apple 参考来源：Apple HIG — Forms、Lists、Privacy、Typography。
- 最终：`prototype/routeflow-ui-ultra/08-import-390.png`、
  `09-settings-390.png`；确认/优化沿用统一 token。
- Typography：标题文楷 400，字段/正文系统 sans 400；Settings 说明性小字与冗余 helper
  已移除，分组标题改为正常对比度；字距 0.01em 基线。
- Whitespace & Grid：表单按 16–20 圆角卡片分组；桌面 760–780 阅读宽度。
- Visual Hierarchy：标题 → 分组 → 主行动/危险操作；隐私说明改为可读信息条。
- Component Proportion：输入 46–50px；主按钮 48–54px；图标按钮 44px。
- Materials：内容表单实色；返回按钮/确认底栏使用玻璃；没有把所有表单控件玻璃化。
- Motion & Feedback：focus-visible 外环、保存状态、Sheet/页面过渡；reduced-motion。
- 仍存在的差距：高德/DeepSeek 第三方服务状态由后端配置决定，UI 无法消除所有错误态差异。
- 最终是否通过：**通过**。

## 11. 桌面端

- Apple 参考来源：Apple 官网式编辑排版原则、HIG Layout、Navigation。
- 最终：`prototype/routeflow-ui-ultra/10-explore-1440.png` … `14-community-1440.png`。
- Typography：桌面标题 40–42px 文楷 400；正文/说明不放大；字距按系统规则。
- Whitespace & Grid：rail + 1060px 的双列首页 / 780px 阅读页 / 1440 全宽地图；
  不再是手机容器居中。
- Visual Hierarchy：桌面 rail、内容标题、主内容分区清楚；Explore 仍是全屏地图。
- Component Proportion：rail 88px 紧凑型，不是 280px 大侧栏；在当前 IA 下更克制。
- Materials：rail 使用 Ultra Clear；内容卡实色；地图页工具栏透明。
- Motion & Feedback：rail hover/active、页面 fade、reduced-motion。
- 仍存在的差距：数据稀疏页面在 1440 下仍有留白；rail 宽度是产品选择，不按规范
  建议的 280px 机械放大。
- 最终是否通过：**通过**。

## 12. 不合格项自查

- [x] 不是普通磨砂玻璃：核心层 blur 2–4px，而非 15–30px。
- [x] 玻璃没有大面积 >0.3 白色填充；面板最高约 0.19。
- [x] 地图在搜索/定位/面板/Tab 后可见。
- [x] 导航不是白色塑料胶囊；中心操作不是蓝色大圆球。
- [x] 解释性小灰字已清理；记录空状态句子使用文楷 400。
- [x] 内容卡保持实色，不是所有卡都玻璃。
- [x] 标题文楷 400，正文系统 sans 400，不再使用大量 700 粗黑。
- [x] 360/375/390/412/430/768/1024/1440 自动化检查通过。
- [x] 浅色/暗色均有真实页面截图。
- [x] 交互与路由功能回归通过（见 `docs/routeflow-ultra-glass.md`）。

## 13. 未完成/需人工确认

1. iPhone Safari standalone PWA 与 Android Chrome 真机验收。
2. 高德 URI 唤起、原生定位/朝向 `MANUAL_TEST_REQUIRED`。
3. Apple Developer HIG 逐页截图对照因网络限制未完成。
4. 按用户要求移除了 Explore 高德图形角标，改为文字署名；正式商用发布前应核对
   高德授权条款。
5. 第三方地图内部控件（缩放、图层、POI 图标）仍使用供应商样式。
