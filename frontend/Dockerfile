FROM node:22-alpine AS build

WORKDIR /app

ARG VITE_AMAP_JS_KEY
ARG NPM_REGISTRY=https://registry.npmmirror.com
ENV VITE_API_BASE_URL=/api/v1 \
    VITE_AMAP_JS_KEY=${VITE_AMAP_JS_KEY}

COPY package.json package-lock.json ./
RUN npm config set registry "${NPM_REGISTRY}" \
    && npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM caddy:2-alpine

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv

EXPOSE 80 443
