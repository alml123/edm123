# Deploy on Railway（本 fork）

目标：稳定公网 HTTPS，适合 Shopify / Resend Webhook。密钥只放 Railway Variables，勿入库。

## 服务拓扑

| Service    | Dockerfile          | 作用                 |
| ---------- | ------------------- | -------------------- |
| `Postgres` | Railway plugin      | `DATABASE_URL`       |
| `web`      | `Dockerfile.web`    | Next.js + 启动时迁移 |
| `worker`   | `Dockerfile.worker` | 同步 / 发信队列      |

根目录 `railway.toml` 默认指向 `Dockerfile.web`。worker 服务在 Railway 上将  
`RAILWAY_DOCKERFILE_PATH=Dockerfile.worker`（或 UI 里选 Dockerfile.worker）。

## 必填变量（web + worker）

从本机 `node scripts/setup.mjs` 生成的密钥复制到 Railway（生产勿混用本地库）：

- `APP_URL` — Railway 提供的 `https://….up.railway.app`（自定义域名亦可）
- `DATABASE_URL` — 引用 Postgres 插件（`${{Postgres.DATABASE_URL}}`）
- `ERMES_ENCRYPTION_KEY` — 64 hex
- `OPS_MESSAGING_SHARED_SECRET` — ≥32 字符
- `COMMERCE_EVENT_WEBHOOK_SECRET` — ≥32 字符
- `PREFERENCE_TOKEN_SECRET` — ≥32 字符
- `ERMES_SETUP_TOKEN` — 可选；公网首次 setup 建议设置
- `NODE_ENV=production`
- `PORT=3000`（web；Railway 通常自动注入）

Shopify / Resend 真实凭据仍在后台「连接与设置」按店填写，不必写进 Railway 变量。

## CLI 概要

```sh
npx @railway/cli login
npx @railway/cli init   # 或 link 已有项目
npx @railway/cli add --database postgres
# 创建 web / worker 服务，分别绑定 Dockerfile，注入上表变量
npx @railway/cli up     # 或接 GitHub：alml123/edm123 分支 cursor/ermes-multi-store-1f92
```

部署后打开 `{APP_URL}/setup` 创建 owner，再填店铺与 Resend。

## 当前实例（alml123）

- 项目：`ermes-edm123`
- `APP_URL`：https://web-production-239ab321.up.railway.app
- 分支部署源：本地 `railway up` / 仓 `alml123/edm123` · `cursor/ermes-multi-store-1f92`
- Docker：已去掉 BuildKit npm cache mount，以兼容 Railway 校验

## Webhook

- Resend：`{APP_URL}/api/resend/webhook`
- Shopify：App URL / webhook 均指向同一 `APP_URL`

跨 org OAuth 仍仅设计文档，无 Partner App 时不要硬接。
