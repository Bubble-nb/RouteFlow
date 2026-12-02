# Create a deployment zip without secrets, node_modules, local data or tests.
# Run from Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File D:\RouteFlow\deploy\make-bundle.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP "routeflow-deploy-stage"
$out = Join-Path $root "routeflow-deploy.zip"

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
if (Test-Path $out) { Remove-Item $out -Force }

New-Item -ItemType Directory -Path $stage | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage "backend") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage "frontend") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage "deploy") | Out-Null

Copy-Item (Join-Path $root "backend\app") (Join-Path $stage "backend\app") -Recurse
Copy-Item (Join-Path $root "backend\scripts") (Join-Path $stage "backend\scripts") -Recurse
Copy-Item (Join-Path $root "backend\requirements.txt") (Join-Path $stage "backend\requirements.txt")
Copy-Item (Join-Path $root "backend\Dockerfile") (Join-Path $stage "backend\Dockerfile")
Copy-Item (Join-Path $root "backend\.dockerignore") (Join-Path $stage "backend\.dockerignore")
Copy-Item (Join-Path $root "backend\.env.example") (Join-Path $stage "backend\.env.example")

Copy-Item (Join-Path $root "frontend\src") (Join-Path $stage "frontend\src") -Recurse
Copy-Item (Join-Path $root "frontend\public") (Join-Path $stage "frontend\public") -Recurse
Copy-Item (Join-Path $root "frontend\index.html") (Join-Path $stage "frontend\index.html")
Copy-Item (Join-Path $root "frontend\package.json") (Join-Path $stage "frontend\package.json")
Copy-Item (Join-Path $root "frontend\package-lock.json") (Join-Path $stage "frontend\package-lock.json")
Copy-Item (Join-Path $root "frontend\tsconfig.json") (Join-Path $stage "frontend\tsconfig.json")
Copy-Item (Join-Path $root "frontend\vite.config.ts") (Join-Path $stage "frontend\vite.config.ts")
Copy-Item (Join-Path $root "frontend\Dockerfile") (Join-Path $stage "frontend\Dockerfile")
Copy-Item (Join-Path $root "frontend\Caddyfile") (Join-Path $stage "frontend\Caddyfile")
Copy-Item (Join-Path $root "frontend\.dockerignore") (Join-Path $stage "frontend\.dockerignore")
Copy-Item (Join-Path $root "frontend\.env.example") (Join-Path $stage "frontend\.env.example")

Copy-Item (Join-Path $root "deploy\docker-compose.yml") (Join-Path $stage "deploy\docker-compose.yml")
Copy-Item (Join-Path $root "deploy\.env.example") (Join-Path $stage "deploy\.env.example")
Copy-Item (Join-Path $root "deploy\README.md") (Join-Path $stage "deploy\README.md")
Copy-Item (Join-Path $root "deploy\cloudflared.service") (Join-Path $stage "deploy\cloudflared.service")

Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $out -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force
Write-Host "Created $out"
