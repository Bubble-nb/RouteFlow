#!/usr/bin/env bash
# Create a Linux-friendly deployment bundle without secrets or local data.
# Run from Git Bash or WSL:
#   bash deploy/make-bundle.sh
set -euo pipefail

cd "$(dirname "$0")/.."

rm -f routeflow-deploy.tar.gz
tar -czf routeflow-deploy.tar.gz \
  --exclude='__pycache__' \
  --exclude='*.pyc' \
  backend/app \
  backend/scripts \
  backend/requirements.txt \
  backend/Dockerfile \
  backend/.dockerignore \
  backend/.env.example \
  frontend/src \
  frontend/public \
  frontend/index.html \
  frontend/package.json \
  frontend/package-lock.json \
  frontend/tsconfig.json \
  frontend/vite.config.ts \
  frontend/Dockerfile \
  frontend/Caddyfile \
  frontend/.dockerignore \
  frontend/.env.example \
  deploy/docker-compose.yml \
  deploy/.env.example \
  deploy/README.md \
  deploy/cloudflared.service \
  deploy/make-bundle.sh

echo "Created $(pwd)/routeflow-deploy.tar.gz"
