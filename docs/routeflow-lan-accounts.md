# RouteFlow 局域网访问与多账号

## 当前可用的入口

同一 Wi-Fi / 局域网内的电脑，浏览器直接打开：

- 主入口：`http://10.95.65.219:5190/`
- 备用入口：`http://10.95.65.219:4174/`（生产构建预览）

两个入口连接同一套账号和公开内容。五个人可以同时用同一个入口，账号靠登录区分，不需要一人一个端口。

**注意：不同端口属于不同浏览器来源，私密行程、Moment 和照片的本地数据库是按来源保存的。请每个使用者固定用其中一个入口，不要在两个端口之间来回切换。**

- 页面会先进入登录页；没有账号时点「注册账号」即可创建。
- 每台电脑、每个浏览器都为登录的账号保留独立的旅行数据。
- 同一台电脑切换账号，旅程、记录、照片、日志互不可见。
- 之前单机版本留下的本地数据，会由这台浏览器里第一个登录的账号接管一次；第二个账号从空工作区开始。
- 退出登录、注销账号都在「设置 → 账号」里。注销需要再次输入密码。

如果这个 IP 变了，在 Windows PowerShell 里运行：

```powershell
Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } |
  Select-Object IPAddress, InterfaceAlias
```

选 WLAN 或正在联网的网卡地址，替换上面链接里的 IP。

## 运行方式

后端只监听本机，由前端同源代理转发，因此局域网设备只需要打开前端链接：

```powershell
# 终端 1：后端
cd D:\RouteFlow\backend
.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8011 --app-dir D:\RouteFlow\backend --env-file D:\RouteFlow\backend\.env

# 终端 2：开发服务器（局域网可访问）
cd D:\RouteFlow\frontend
$env:RF_API_TARGET = "http://127.0.0.1:8011"
npm run dev -- --host 0.0.0.0 --port 5190 --strictPort
```

生产构建预览也可以用同一个代理：

```powershell
cd D:\RouteFlow\frontend
npm run build
$env:RF_API_TARGET = "http://127.0.0.1:8011"
npm run preview -- --host 0.0.0.0 --port 4174 --strictPort --bypass-lock
```

然后把 `http://<局域网 IP>:4174/` 发给同一网络里的电脑。4174 当前已经作为备用入口运行。

## 注意

- 这是可信局域网内的账号系统，没有邮箱验证、找回密码、内容审核或举报入口；不要把端口转发到公网。
- 浏览器定位、安装 PWA 需要 HTTPS 或 localhost。局域网 HTTP 下，留痕的「附近」定位不可用；行程和记录本身仍可使用。
- 如果其他电脑打不开，检查 Windows 防火墙是否允许 Node.js 的专用网络入站连接，并确认两台电脑在同一个 Wi-Fi。
- 公开主页展示作者主动公开的记录（文字、时间、地点名和第一张照片的缩略封面）和留痕；未公开的记录与照片不会上传。
- 在「记录」里点每条记录上的「私密 / 公开」即可切换；进入 Moment 编辑页也有同一个开关。公开主页用「记录 / 留痕」两栏切换查看。
