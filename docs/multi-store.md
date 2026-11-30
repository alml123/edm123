# Multi-store (fork)

This fork adds an `ermes_store` table so one Ermes installation can hold multiple
Shopify shops, each with its own sealed Shopify and Resend credentials.

## API

Authenticated browser session required (`ermes_session` cookie, same-origin POST).

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/stores` | List stores and sync summaries |
| `POST` | `/api/stores` | Create a store `{ "name", "shopDomain?" }` |
| `GET` | `/api/stores/:storeId` | Store detail |
| `POST` | `/api/stores/:storeId` | Actions: `merchant`, `integrations`, `connect-shopify`, `shopify-sync`, `delivery` |

Legacy `/api/onboarding` still manages the **primary** store only.

## Messaging isolation

`email_subscriber`, `email_campaign` and `email_flow` rows carry a required
`store_id` (FK to `ermes_store`). Subscriber emails are unique per store
`(store_id, email)`.

- Create/list with `store_id` / `storeId` to keep audiences and automations apart.
- Campaign and flow sends resolve that row's store and call **that store's**
  Resend API key + sender.
- Shopify customer sync and storefront signup attach subscribers to the store
  matching the shop domain.

## Auth note

Shopify still uses the client-credentials grant. Apps and shops must live in the
same Shopify organisation unless you later add OAuth for cross-org installs.

## Licence

Changes remain under AGPL-3.0-only. See `LICENSE` and `NOTICE`.
