# RouteFlow 部署与验收

## 组成

- `frontend/`：Vite + React 19 + TypeScript，构建产物为 `frontend/dist/`。
- `backend/`：FastAPI，负责 AI 提取、POI 搜索、道路规划和 `/_AmapService` 安全代理。
- 数据默认只保存在浏览器 IndexedDB，不上传行程本身；AI 导入时文件/文字会发送到配置的 AI 服务。

## 本地开发

```bash
# 后端
cd backend
.venv/Scripts/python -m uvicorn app.main:app --host 0.0.0.0 --port 8000

# 前端（另一个终端）
cd frontend
npm run dev -- --host --port 5180
```

打开 `http://127.0.0.1:5180/`。同一 Wi-Fi 下 Android 浏览器使用电脑局域网 IP。

## 环境变量

只在 `backend/.env` 保存服务端密钥，禁止提交：

```env
AMAP_WEB_SERVICE_KEY=...
AMAP_SECURITY_JS_CODE=...
AI_PROVIDER=deepseek
AI_API_KEY=...
AI_BASE_URL=https://api.deepseek.com
AI_MODEL=deepseek-chat
AI_SUPPORTS_VISION=false
MAX_FILE_SIZE_MB=20
MAX_UPLOAD_TOTAL_MB=50
MAX_UPLOAD_FILES=10
RATE_LIMIT_PER_MINUTE=300
CORS_ALLOWED_ORIGINS=https://your-domain.example
```

前端只保留公开的 AMap JS Key 于 `frontend/.env.local`；不要把 Web 服务 Key 或 AI Key 放进 `VITE_` 变量。
后端 AMap client 使用 `trust_env=False`，避免错误继承失效代理。

## 生产构建

```bash
cd frontend
npm ci
npm run build
```

将 `frontend/dist/` 作为静态站点根目录。必须把 `/api/` 和 `/_AmapService/` 反向代理到 FastAPI；其余路径回退 `index.html`，否则 React Router 深链接会 404。

Nginx 示例：

```nginx
server {
    listen 443 ssl;
    server_name your-domain.example;
    root /var/www/routeflow;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /_AmapService/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
    }
}
```

## PWA

- `manifest.webmanifest`、图标和 `sw.js` 位于 `frontend/public/`，构建时复制到 `dist/`。
- Service Worker 只在生产构建注册；开发环境不注册，避免 HMR 缓存。
- PWA 安装和 Service Worker 需要 HTTPS（`localhost` 例外）。局域网 HTTP 通常不能安装。
- 离线缓存只保证 app shell 和本地行程；高德跨域瓦片、AMap JS 与 `/api` 不缓存，离线地图会空白。
- 更新：新 Service Worker 安装后会出现“新版本可用 · 刷新”；点击后 `skipWaiting` 并 reload。缓存版本号在 `public/sw.js` 中递增。

## 验收命令

```bash
cd frontend
npx tsc --noEmit
npm test -- --run
npm run build

cd ../backend
.venv/Scripts/python -m pytest -q
curl http://127.0.0.1:8000/api/v1/health
```

前端 smoke（需要先运行 Vite dev server 5180；以下命令在仓库根目录执行）：

```bash
node scripts/smoke-e2e.mjs
```

生产离线 smoke（先构建，再启动 preview）：

```bash
cd frontend && npm run build
npx vite preview --host 127.0.0.1 --port 4173 --strictPort
# 另一个终端，在仓库根目录：
RF_BASE=http://127.0.0.1:4173 RF_OFFLINE=1 node scripts/smoke-e2e.mjs
```

## Android 真机必测（当前未完成）

- 文件选择 / 图片上传。
- 地图触摸缩放与拖动。
- 编辑页拖拽排序。
- PWA 安装、断网启动、离线查看。
- 高德 URI 唤起、目标地点正确性、定位、手机朝向、实际步行导航。
- 从高德返回网页后，Day、目标站和游览状态保持。

未完成真机项不得在交付中标记为“已通过”。
