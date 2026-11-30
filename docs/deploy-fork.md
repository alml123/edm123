# 自托管部署要点（本 fork）

面向 `alml123/edm123` 多店 fork。不含真实密钥；跨 org OAuth **仅设计**，无 Partner App 凭据时不要硬接。

## 1. 准备环境

- Node.js ≥ 22.12、PostgreSQL
- 复制 `.env.example` → `.env`，生成并保管加密密钥（勿提交 `.env`）
- 无 Docker 时可用本机 Postgres：`npm run db:migrate`，再分别启动 `dev:web` / `dev:worker`
- Docker Compose 见上游 [`docs/self-hosting.md`](./self-hosting.md)

## 2. HTTPS 与 `APP_URL`

生产必须用公网 **HTTPS** 源站：

```dotenv
APP_URL=https://messages.example.com
```

- 反向代理终止 TLS，转发到 web（默认本机 `127.0.0.1:3025`）
- 登录会校验 Origin；Webhook、退订链接、店头表单都依赖该可达地址
- 仅 SSH 隧道适合调试后台，**不能**替代公网 Webhook

## 3. Shopify（当前：同 org client credentials）

每店在「连接与设置」填写：

- `*.myshopify.com` 域名
- Dev Dashboard 应用的 Client ID / Client Secret（应用与店铺须同一 Shopify 组织）
- 需要的 Admin scopes；发布 theme extension / `shopify.app.toml` 见 [`docs/shopify.md`](./shopify.md)

Webhook 与 App Proxy 需指向上述 `APP_URL`。跨商家 / 跨 org 安装见计划文档中的 OAuth 设计；落地前继续用同 org 路径。

## 4. Resend（按店）

每店独立：

- Resend API Key
- 发件人名称 / 已验证发信域名下的 From 地址
- （可选）Webhook 签名密钥 → `{APP_URL}/api/resend/webhook`

启用「邮件发送」前先在 Resend 验证域名。Campaign / Flow / 测试信按活动所属 `store_id` 路由到该店 Resend。

## 5. 多店数据隔离

`store_id` 已挂在：订阅者、活动、流程、分群、模板、**报名表单**。运营后台用店铺切换器过滤列表与创建。店头 overlay 表单按 `shop_domain` → `store_id` 解析，避免串店。

## 6. 升级与备份

- 拉代码后：`npm run db:migrate`（或 Compose 启动时由 web 迁移）
- 同时备份数据库与 `.env`（加密密钥丢失则无法解密已存凭据）
- 许可：AGPL-3.0-only（见 `LICENSE`、`NOTICE`）

## 7. 临时公网（Cloudflare quick tunnel）

本 Cloud Agent 环境**不能**用 Cursor `publish-app`（run 未绑定可发布仓）。可用 `cloudflared tunnel --url http://127.0.0.1:3025` 暴露本机 web：

1. 本机 Postgres + `npm run db:migrate`
2. `APP_URL` 设为隧道给出的 `https://*.trycloudflare.com`
3. 启动 `dev:web`（3025）与 `dev:worker`
4. 浏览器打开 `{APP_URL}/setup` 创建首个 owner（未设 `ERMES_SETUP_TOKEN` 时无需安装密钥）

Webhook 基址：`{APP_URL}/api/resend/webhook`、Shopify webhook 指向同一 `APP_URL`。

**限制**：quick tunnel 无 SLA，URL 重启会变；Agent VM 结束后不可用。Shopify 生产 Webhook 请改用命名 Cloudflare Tunnel 或长期主机 + 固定 HTTPS 域名。
