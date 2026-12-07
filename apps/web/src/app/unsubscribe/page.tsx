import { getStore } from "@ermes/db";

import { resolveUnsubscribeTarget } from "@/lib/unsubscribe-token";

export const dynamic = "force-dynamic";

export default function UnsubscribePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const paramsPromise = searchParams ?? Promise.resolve({});
  return (
    <main className="auth-page">
      <UnsubscribePanel searchParams={paramsPromise} />
    </main>
  );
}

interface StoreBrand {
  logoUrl: string;
  name: string;
  url: string;
}

async function storeBrand(storeId?: string): Promise<StoreBrand | null> {
  if (!storeId) return null;
  try {
    const store = await getStore(storeId);
    const merchant = (store.merchant ?? null) as {
      logoUrl?: string;
      storeName?: string;
      storefrontUrl?: string;
    } | null;
    return {
      logoUrl: merchant?.logoUrl ?? "",
      name: merchant?.storeName || store.name || "",
      url:
        merchant?.storefrontUrl ||
        (store.shopDomain ? `https://${store.shopDomain}` : ""),
    };
  } catch {
    return null;
  }
}

function BrandHeader({ brand }: { brand: StoreBrand | null }) {
  if (!brand) return null;
  return brand.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={brand.name} className="unsubscribe-logo" src={brand.logoUrl} />
  ) : (
    <p className="eyebrow">{brand.name}</p>
  );
}

async function UnsubscribePanel({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const legacyEmail = typeof params.email === "string" ? params.email : "";
  const status = typeof params.status === "string" ? params.status : "";
  const target = await resolveUnsubscribeTarget(token);
  const brand = await storeBrand(target?.storeId);
  const fromName = brand?.name || "this store";

  if (status === "unsubscribed") {
    return (
      <section className="auth-card unsubscribe-card">
        <BrandHeader brand={brand} />
        <h1>You&apos;re unsubscribed</h1>
        <p className="muted">
          {target?.email ? <strong>{target.email}</strong> : "This address"}{" "}
          will no longer receive marketing emails from {fromName}. Order and
          shipping updates will still arrive as usual.
        </p>
        {brand?.url ? (
          <p>
            <a href={brand.url}>Back to {brand.name}</a>
          </p>
        ) : null}
      </section>
    );
  }

  if (target?.email && target.storeId) {
    return (
      <section className="auth-card unsubscribe-card">
        <BrandHeader brand={brand} />
        <h1>Unsubscribe from {fromName} emails?</h1>
        <p className="muted">
          <strong>{target.email}</strong> will stop receiving marketing emails
          from {fromName}. Order and shipping updates are not affected.
        </p>
        <form method="post" action="/api/store/email-unsubscribe">
          <input type="hidden" name="token" value={token} />
          <button className="primary" type="submit">
            Unsubscribe
          </button>
        </form>
        {brand?.url ? (
          <p className="muted">
            <a href={brand.url}>Keep me subscribed</a>
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="auth-card unsubscribe-card">
      <h1>Unsubscribe</h1>
      {token || status === "link-invalid" ? (
        <p className="notice">
          This link has expired. Enter your email and we&apos;ll send you a new
          secure link.
        </p>
      ) : (
        <p className="muted">
          Enter your email and we&apos;ll send you a secure link to manage your
          subscription.
        </p>
      )}
      <form className="form" method="post" action="/api/preferences/link">
        <label>
          Email
          <input
            name="email"
            type="email"
            required
            defaultValue={legacyEmail}
          />
        </label>
        <button type="submit">Send secure link</button>
      </form>
    </section>
  );
}
