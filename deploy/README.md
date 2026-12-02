# RouteFlow 云服务器部署

这个目录把 RouteFlow 打包成「Caddy + 前端静态文件 + FastAPI 后端」的 Docker 服务，
对外只开放 80/443，后端不直接暴露到公网。

## 1. 服务器准备

推荐：

- 腾讯云 / 阿里云轻量应用服务器
- 2 核 2G 起
- **系统镜像选 Ubuntu 22.04 或 24.04**，不要选 DeepSeek Harness 等应用镜像
- **地域优先香港**：免 ICP 备案；国内地域用域名需要备案
- 安全组开放 80 和 443，22 只对自己的 IP 开放
- 2G 内存建议加 2G swap，构建前端时不会因内存不足失败：

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

装 Docker（Ubuntu）：

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
# 重新登录后生效
docker compose version
```

## 2. 域名

买一个域名，添加 A 记录指向服务器公网 IP，例如：

```text
routeflow.example.com -> 1.2.3.4
```

等 DNS 生效后再启动，Caddy 才能自动申请 Let's Encrypt 证书。

## 2.5 最快方案：北京/国内服务器 + Cloudflare Tunnel（无域名/免备案）

这是比赛赶时间最快的路径，但属于临时公网演示：

1. 服务器和 Docker 按上面的步骤准备好
2. `deploy/.env` 里把 `DOMAIN` 改成 `:80`（Caddy 只监听 HTTP，HTTPS 由 Cloudflare 提供）
3. 后端 `.env` 正常填高德和 AI Key
4. 启动：

```bash
cd /opt/routeflow/deploy
docker compose up -d --build
```

5. 安装 cloudflared 并开隧道：

```bash
curl -L --fail -o /usr/local/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x /usr/local/bin/cloudflared
cloudflared tunnel --url http://127.0.0.1:80 --no-autoupdate --protocol http2
```

终端会打印一个 `https://xxxx.trycloudflare.com` 地址，把它发给评委。
这个地址是 HTTPS，PWA 安装和定位都能用，不依赖你家里电脑。

如果 GitHub 下载慢，可以在能上网的电脑下载 Linux 版 cloudflared，
用 `scp` 上传到服务器。

### 保持隧道运行

比赛前先启动，评委体验期间不要重启服务器。也可以用 systemd：

```bash
cp /opt/routeflow/deploy/cloudflared.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now cloudflared
journalctl -u cloudflared -f
```

> Quick Tunnel 的地址在 cloudflared 重启后可能变化，所以比赛当天启动后不要再重启隧道。
> 如果要固定地址，需要买一个域名并配 Named Tunnel；这比 Quick Tunnel 多一步，但更稳。
>
> 合规提醒：国内服务器通过境外隧道对公网提供网站，正式长期运营仍可能需要 ICP 备案；
> 这个方案只建议作为比赛期间的临时演示。要长期稳定，选香港服务器或完成备案。

## 3. 上传项目

把 `routeflow-deploy.tar.gz` 上传并解压到服务器，例如：

```bash
mkdir -p /opt/routeflow
cd /opt/routeflow
tar -xzf routeflow-deploy.tar.gz
```

或者从你电脑上传：

```powershell
scp .\routeflow-deploy.tar.gz root@服务器IP:/opt/routeflow/
```

目录里应该有 `backend/`、`frontend/`、`deploy/`，没有 `.env`、`node_modules` 或本机数据。

## 4. 填写配置

```bash
cd /opt/routeflow/deploy
cp .env.example .env
nano .env
```

填写：

- `DOMAIN=routeflow.example.com`
- `VITE_AMAP_JS_KEY=你的高德 JS Key`

然后配置后端密钥：

```bash
cd /opt/routeflow/backend
cp .env.example .env
nano .env
```

至少填写：

- `AMAP_WEB_SERVICE_KEY`
- `AMAP_SECURITY_JS_CODE`
- AI 相关：`AI_PROVIDER`、`AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL`
- `CORS_ALLOWED_ORIGINS=https://routeflow.example.com`

> `.env` 只放在服务器上，不要提交到 Git，也不要打进前端。

## 5. 启动

```bash
cd /opt/routeflow/deploy
mkdir -p data
docker compose up -d --build
docker compose logs -f web
```

打开 `https://你的域名/`。首次启动 Caddy 申请证书可能需要几十秒。
后端不会映射到公网，只通过 Caddy 的 `/api` 和 `/_AMapService` 访问。

## 6. 创建邀请码和账号

注册默认需要一次性邀请码：

```bash
cd /opt/routeflow/deploy
docker compose exec backend python scripts/create_invites.py --count 5
docker compose exec backend python scripts/create_invites.py --list
```

把邀请码私下发给评委。注册页最下面有邀请码输入框。

如果要做「评委体验」账号，可以先注册一个演示账号，再在作品说明里提供账号密码；
或者后续加一个只读演示入口（目前未实现）。

## 7. 迁移本机已有账号/留痕

如果要把当前电脑上的账号、留痕、公开记录一起带过去：

1. 先停止本机后端，确保 SQLite WAL 已经落盘
2. 把 `backend/data/trace.sqlite3`、`trace.sqlite3-wal`、`trace.sqlite3-shm` 复制到服务器的 `deploy/data/`
3. 再执行 `docker compose up -d`

如果不需要旧数据，保持 `deploy/data` 为空即可，服务器会新建数据库。

## 8. 更新版本

重新上传项目后：

```bash
cd /opt/routeflow/deploy
docker compose up -d --build
```

`deploy/data` 是宿主机目录，重建容器不会丢账号和公开记录。

## 9. 备份

```bash
cd /opt/routeflow/deploy
tar czf "/root/routeflow-data-$(date +%F).tgz" data
```

建议每周备份一次。

## 10. PWA 安装

评委用手机打开 HTTPS 域名：

- Android Chrome：点「安装应用」
- iPhone Safari：分享 →「添加到主屏幕」
- 桌面 Chrome/Edge：地址栏右侧安装图标

安装后是全屏 PWA，不是应用商店应用。更新只需要更新服务器。

## 常见问题

- **Caddy 证书申请失败**：检查域名 A 记录是否指向服务器、80/443 是否开放、DNS 是否生效。
- **地图不显示**：检查 `VITE_AMAP_JS_KEY` 是否正确，改完需要 `docker compose build web --no-cache` 重新构建前端。
- **登录/导入失败**：检查 `backend/.env` 的密钥和 `docker compose logs backend`。
- **注册提示邀请码无效**：用 `create_invites.py --list` 查看未使用邀请码；每个只能用一次。
- **评委打开很慢**：确认服务器地域和带宽；香港服务器国内访问通常可用，但不如国内备案服务器稳定。
