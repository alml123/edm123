import { getMessagingService } from "@ermes/db";

import { BrandHeader, brandCardProps, storeBrand } from "@/lib/store-brand";

export const dynamic = "force-dynamic";

export default function PreferencesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const paramsPromise = searchParams ?? Promise.resolve({});
  return (
    <main className="auth-page">
      <PreferencesPanel searchParams={paramsPromise} />
    </main>
  );
}

async function PreferencesPanel({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const legacyEmail = typeof params.email === "string" ? params.email : "";
  const status = typeof params.status === "string" ? params.status : "";
  const service = getMessagingService();
  // Links are store-scoped opaque tokens (see /api/preferences/link). The
  // old signed tokens carry no store, so they cannot change anything.
  const link = token
    ? await service.resolveEmailPreferenceLink(token, "preferences")
    : null;
  const storeId =
    link && typeof link.storeId === "string" ? link.storeId : undefined;
  const brand = await storeBrand(storeId);
  const fromName = brand?.name || "this store";
  const subscriber =
    link && storeId
      ? ((
          await service.listEmailSubscribers({
            email: link.email,
            store_id: storeId,
          })
        )[0] ?? null)
      : null;

  if (link && storeId) {
    return (
      <section
        className="auth-card unsubscribe-card"
        {...brandCardProps(brand)}
      >
        <BrandHeader brand={brand} />
        <h1>Email preferences</h1>
        {status === "saved" ? (
          <p className="notice">Your preferences are saved.</p>
        ) : null}
        <p className="muted">
          Choose what <strong>{link.email}</strong> receives from {fromName}.
          Order and shipping updates always arrive.
        </p>
        <form className="form" method="post" action="/api/preferences">
          <input name="token" type="hidden" value={token} />
          <label className="checkboxRow">
            <input
              name="marketing_email"
              type="checkbox"
              defaultChecked={
                Boolean(subscriber) && subscriber?.subscribed !== false
              }
            />
            News, launches and offers from {fromName}
          </label>
          <button className="primary" type="submit">
            Save preferences
          </button>
        </form>
        {brand?.url ? (
          <p className="muted">
            <a href={brand.url}>Back to {brand.name}</a>
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className="auth-card unsubscribe-card">
      <h1>Email preferences</h1>
      {status === "link-sent" ? (
        <p className="notice">
          If that address is subscribed, a secure link will arrive shortly.
        </p>
      ) : token || status === "link-invalid" ? (
        <p className="notice">
          This link has expired. Enter your email and we&apos;ll send you a new
          one.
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
