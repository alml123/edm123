/**
 * NZ+AU lifecycle product/collection alignment (top ecommerce EDM pattern).
 *
 * Welcome: {{#each recommended_collections}} — send-time rules/goal merchandising
 *   (worker enrichPersonalizationContext). Preview samples use live storefront.
 * Win-back: {{#each items}} last-order (send-time Shopify/commerce lookup) +
 *   {{#each recommended_collections}} affinity recs excluding purchased SKUs.
 * Cart / checkout / FP / Replenishment: cart/order dynamic items only.
 * Sunset: no product block.
 *
 * Product URLs/images/prices come from live storefront / order payload — not invented.
 * Prompt v4 colours + NZ/AU hard isolation + codes unchanged.
 *
 *   DATABASE_URL=… ERMES_ENCRYPTION_KEY=… npx tsx scripts/aml-fix-hardcoded-products.ts
 */
import fs from "node:fs";
import path from "node:path";
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";
import { renderHandlebarsTemplate } from "../packages/core/src/render-template.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const MATCHA_PREFIX = "store_56";
const OUT =
  "/cursor/stores/bc-01a22dd3-b2cc-7ea0-aa91-949fcca3c0b8/media/aml-lifecycle-previews";
const dryRun = process.argv.includes("--dry-run");

const C = {
  page: "#D8CFC2",
  ivory: "#F8F5EF",
  navy: "#17263B",
  gold: "#E1C795",
  white: "#FFFFFF",
  muted: "#5C6570",
  divider: "#E4DED4",
  ink: "#1A1A1A",
  navFill: "#F8F5EF",
};

type LiveProduct = {
  title: string;
  handle: string;
  url: string;
  image: string;
  priceLabel: string;
};

type LiveCollection = {
  handle: string;
  title: string;
  why: string;
  url: string;
  products: LiveProduct[];
};

type Market = {
  storeId: string;
  label: "NZ" | "AU";
  brand: string;
  domain: string;
  addressLines: string[];
  slogan: string;
  navLinks: Array<{ label: string; path: string }>;
  socialLinks: Array<{ label: string; url: string }>;
  ship: string;
  currencyNote: string;
  currencyPrefix: string;
  logoUrl: string;
  welcomeHandles: string[];
  winbackHandles: string[];
  sampleItems: Array<{
    title: string;
    variant_title?: string;
    quantity: number;
    thumbnail: string;
    image_alt: string;
    product_url: string;
    unit_price: string;
    line_price: string;
  }>;
};

const COLLECTION_WHY: Record<string, string> = {
  "best-sellers":
    "Formulas customers reorder — clear labels, trusted actives, no guesswork.",
  "metabolic-health":
    "Everyday metabolic support with transparent dosing and premium sourcing.",
  "performance-muscle":
    "Training-day staples built for consistent routines and clear benefits.",
  "longevity-wellness":
    "Long-game wellness formulas for focus, recovery, and daily resilience.",
  "mens-vitality":
    "Targeted men’s vitality formulas with science-led ingredients and clear labels.",
};

const AML_SOCIALS: Array<{ label: string; url: string }> = [
  { label: "Instagram", url: "https://www.instagram.com/alphamenslab/" },
  {
    label: "Facebook",
    url: "https://www.facebook.com/profile.php?id=61559989541522",
  },
];

const markets: Market[] = [
  {
    storeId: NZ,
    label: "NZ",
    brand: "AlphaMens Lab",
    domain: "https://alphamenslab.co.nz",
    addressLines: [
      "Level 26, HSBC Tower",
      "188 Quay Street",
      "Auckland CBD, New Zealand",
    ],
    slogan: "Feel better. Perform better.",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    ship: "Free NZ shipping on orders NZ$99+",
    currencyNote: "NZD",
    currencyPrefix: "NZ$",
    // Square mark PNG — email-safe (Shopify .avif/.webp often blank in clients).
    logoUrl:
      process.env.AML_EMAIL_LOGO_URL ??
      "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/Alphamens_Lab__logo_2.pdf.webp?v=1785828854",
    welcomeHandles: ["best-sellers", "metabolic-health", "performance-muscle"],
    winbackHandles: ["best-sellers", "longevity-wellness"],
    sampleItems: [
      {
        title: "Sample last order",
        variant_title: "One-time",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/01-tongkat-main.webp?v=1795858243",
        image_alt: "Sample last order",
        product_url: "https://alphamenslab.co.nz/collections/all",
        unit_price: "64.95",
        line_price: "64.95",
      },
    ],
  },
  {
    storeId: AU,
    label: "AU",
    brand: "AlphaMens Lab",
    domain: "https://alphamenslab.com.au",
    addressLines: [
      "Level 19, Chifley Tower",
      "2 Chifley Square",
      "NSW 2000 Australia",
    ],
    slogan: "Feel better. Perform better.",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    ship: "Free shipping A$99+",
    currencyNote: "AUD",
    currencyPrefix: "A$",
    logoUrl:
      process.env.AML_EMAIL_LOGO_URL ??
      "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/Alphamens_Lab__logo_2.pdf.webp?v=1785828854",
    welcomeHandles: ["best-sellers", "metabolic-health", "performance-muscle"],
    winbackHandles: ["best-sellers", "longevity-wellness"],
    sampleItems: [
      {
        title: "Sample last order",
        variant_title: "One-time",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-tongkat-main.webp?v=1795858357",
        image_alt: "Sample last order",
        product_url: "https://alphamenslab.com.au/collections/all",
        unit_price: "69.95",
        line_price: "69.95",
      },
    ],
  },
];

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function fetchLiveCollections(
  m: Market,
  handles: string[],
  productsPerCollection = 3,
): Promise<LiveCollection[]> {
  const host = m.domain.replace("https://", "");
  const listRes = await fetch(`https://${host}/collections.json?limit=50`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!listRes.ok)
    throw new Error(`collections.json ${host} → ${listRes.status}`);
  const listJson = (await listRes.json()) as {
    collections?: Array<{ handle: string; title: string }>;
  };
  const byHandle = new Map(
    (listJson.collections ?? []).map((c) => [c.handle, c.title]),
  );

  const out: LiveCollection[] = [];
  for (const handle of handles) {
    const title = byHandle.get(handle);
    if (!title) throw new Error(`Missing collection ${handle} on ${host}`);
    const why = COLLECTION_WHY[handle];
    if (!why) throw new Error(`No why-copy for collection ${handle}`);

    const prodRes = await fetch(
      `https://${host}/collections/${handle}/products.json?limit=12`,
      { signal: AbortSignal.timeout(20_000) },
    );
    if (!prodRes.ok)
      throw new Error(
        `collection products ${host}/${handle} → ${prodRes.status}`,
      );
    const prodJson = (await prodRes.json()) as {
      products?: Array<{
        title: string;
        handle: string;
        images?: Array<{ src?: string }>;
        variants?: Array<{ price?: string; available?: boolean }>;
      }>;
    };
    const products: LiveProduct[] = (prodJson.products ?? [])
      .filter((p) => p.handle && p.title)
      .slice(0, productsPerCollection)
      .map((p) => {
        const price = p.variants?.[0]?.price;
        const image = p.images?.[0]?.src;
        if (!image)
          throw new Error(`No image for ${host}/products/${p.handle}`);
        if (!price)
          throw new Error(`No price for ${host}/products/${p.handle}`);
        return {
          title: p.title,
          handle: p.handle,
          url: `${m.domain}/products/${p.handle}`,
          image,
          priceLabel: `From ${m.currencyPrefix}${price}`,
        };
      });
    if (products.length < 2)
      throw new Error(`Collection ${handle} on ${host} returned <2 products`);
    out.push({
      handle,
      title,
      why,
      url: `${m.domain}/collections/${handle}`,
      products,
    });
  }
  return out;
}

function logoHeader(m: Market) {
  return `<tr>
    <td align="center" style="background:${C.white};padding:28px 32px 22px 32px;border-bottom:1px solid ${C.divider};font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <a href="${m.domain}" style="text-decoration:none;">
        <img src="${m.logoUrl}" width="180" alt="${escapeHtml(m.brand)}" style="display:block;width:180px;max-width:70%;height:auto;border:0;margin:0 auto;" />
      </a>
    </td>
  </tr>`;
}

function deepBlueHero(eyebrow: string, headline: string, support: string) {
  return `<tr>
    <td align="center" style="background:${C.navy};padding:36px 40px 32px 40px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <div style="margin:0 0 14px 0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${C.gold};font-weight:700;">${escapeHtml(eyebrow)}</div>
      <h1 style="margin:0 0 14px 0;font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.2;font-weight:400;color:${C.white};">${headline}</h1>
      <p style="margin:0;font-size:15px;line-height:1.55;color:${C.white};opacity:0.92;">${support}</p>
    </td>
  </tr>`;
}

function itemsBlock() {
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:8px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" align="center" style="width:536px;max-width:100%;margin:0 auto;border-collapse:collapse;">
        {{#each items}}
        <tr>
          <td width="72" valign="middle" align="left" style="padding:20px 16px 20px 0;border-bottom:1px solid ${C.divider};width:72px;text-align:left;">
            {{#if thumbnail}}<a href="{{#if product_url}}{{product_url}}{{else}}{{../checkout_url}}{{/if}}" style="text-decoration:none;"><img src="{{thumbnail}}" width="64" height="64" alt="{{#if image_alt}}{{image_alt}}{{else}}{{title}}{{/if}}" style="display:block;width:64px;height:64px;object-fit:contain;border:0;background:${C.white};" /></a>{{/if}}
          </td>
          <td valign="middle" align="left" style="padding:20px 8px;border-bottom:1px solid ${C.divider};text-align:left;">
            <p style="margin:0 0 4px 0;font-size:15px;line-height:1.35;color:${C.navy};font-weight:700;text-align:left;">{{title}}</p>
            {{#if variant_title}}<p style="margin:0;font-size:12px;line-height:1.35;color:${C.muted};text-align:left;">{{variant_title}} · Qty {{quantity}}</p>{{else}}<p style="margin:0;font-size:12px;line-height:1.35;color:${C.muted};text-align:left;">Qty {{quantity}}</p>{{/if}}
          </td>
          <td width="90" align="right" valign="middle" style="padding:20px 0;border-bottom:1px solid ${C.divider};white-space:nowrap;text-align:right;">
            <p style="margin:0;font-size:15px;line-height:1.35;color:${C.navy};font-weight:700;">{{formatCurrency line_price ../currency}}</p>
          </td>
        </tr>
        {{/each}}
      </table>
    </td>
  </tr>`;
}

/**
 * Send-time Handlebars block — filled by worker enrichPersonalizationContext.
 * Keep ALL Handlebars tags inside a single <td> so raw/unrendered previews do
 * not hoist `{{#if}}…` text above the header (browsers relocate illegal table text).
 */
function collectionsBlockDynamic(sectionEyebrow: string) {
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:0;font-family:Arial,Helvetica,sans-serif;text-align:center;">
{{#if recommended_collections}}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>
          <td align="center" style="background:${C.ivory};padding:20px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
            <div style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${C.gold};font-weight:700;margin-bottom:4px;">${escapeHtml(sectionEyebrow)}</div>
            <p style="margin:0;font-size:13px;line-height:1.45;color:${C.muted};">Science-led formulas. Clear labels. Premium sourcing.</p>
          </td>
        </tr>
{{#each recommended_collections}}
        <tr>
          <td align="center" style="background:${C.ivory};padding:16px 32px 4px 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
            <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" align="center" style="width:536px;max-width:100%;margin:0 auto;border-collapse:collapse;border:1px solid ${C.divider};background:${C.white};">
              <tr>
                <td align="left" style="padding:18px 16px 6px 16px;text-align:left;">
                  <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${C.gold};font-weight:700;margin-bottom:8px;">{{title}}</div>
                  <p style="margin:0 0 4px 0;font-size:13px;line-height:1.5;color:${C.muted};">{{why}}</p>
                </td>
              </tr>
              <tr>
                <td style="padding:0;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                    {{#each products}}
                    <tr>
                <td width="72" valign="middle" align="center" style="padding:14px 12px 14px 16px;width:72px;text-align:center;border-bottom:1px solid ${C.divider};">
                  <a href="{{url}}" style="text-decoration:none;"><img src="{{image}}" width="56" height="56" alt="{{title}}" style="display:block;width:56px;height:56px;object-fit:contain;border:0;margin:0 auto;background:${C.white};" /></a>
                </td>
                <td valign="middle" align="left" style="padding:14px 8px;text-align:left;border-bottom:1px solid ${C.divider};">
                  <p style="margin:0 0 4px 0;font-size:14px;line-height:1.35;color:${C.navy};font-weight:700;"><a href="{{url}}" style="color:${C.navy};text-decoration:none;">{{title}}</a></p>
                  <p style="margin:0;font-size:12px;color:${C.muted};">{{priceLabel}}</p>
                </td>
                <td width="72" valign="middle" align="right" style="padding:14px 16px 14px 0;text-align:right;border-bottom:1px solid ${C.divider};">
                  <a href="{{url}}" style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${C.navy};text-decoration:none;">View</a>
                </td>
              </tr>
                    {{/each}}
                  </table>
                </td>
              </tr>
              <tr>
                <td align="center" style="padding:12px 16px 18px 16px;text-align:center;">
                  <a href="{{url}}" style="display:inline-block;padding:11px 18px;border:1px solid ${C.navy};font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${C.navy};text-decoration:none;">Shop {{title}}&nbsp;&rarr;</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
{{/each}}
      </table>
{{/if}}
    </td>
  </tr>`;
}

function offerCodeBlock(offer: {
  code: string;
  percentLabel: string;
  detail: string;
}) {
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:20px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" align="center" style="width:536px;max-width:100%;margin:0 auto;border-collapse:collapse;border:1px solid ${C.navy};background:${C.white};">
        <tr>
          <td align="center" style="padding:22px 24px;text-align:center;">
            <div style="margin:0 0 10px 0;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${C.gold};font-weight:700;">Your code · ${escapeHtml(offer.percentLabel)}</div>
            <p style="margin:0 0 10px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.2;letter-spacing:0.04em;color:${C.navy};font-weight:400;">${escapeHtml(offer.code)}</p>
            <p style="margin:0;font-size:13px;line-height:1.45;color:${C.muted};">${escapeHtml(offer.detail)}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}

function primaryCta(label: string, href: string, shipLine: string) {
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:28px 32px 12px 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" align="center" style="width:536px;max-width:100%;margin:0 auto;border-collapse:collapse;">
        <tr>
          <td align="center" style="background:${C.navy};text-align:center;">
            <a href="${href}" style="display:block;padding:16px 24px;min-height:44px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:${C.white};text-decoration:none;text-align:center;line-height:1.2;">${label}</a>
          </td>
        </tr>
      </table>
      <p style="margin:14px 0 0 0;text-align:center;font-size:12px;line-height:1.45;color:${C.muted};">${escapeHtml(shipLine)}</p>
    </td>
  </tr>`;
}

function promptFooter(m: Market) {
  const host = m.domain.replace("https://", "");
  const navCells = m.navLinks
    .map(
      (n, i) =>
        `${i > 0 ? `<td width="12" style="font-size:0;line-height:0;">&nbsp;</td>` : ""}<td align="center" style="border:1px solid ${C.navy};background:${C.navFill};text-align:center;">
            <a href="${m.domain}${n.path}" style="display:inline-block;padding:11px 16px;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${C.navy};text-decoration:none;text-align:center;">${escapeHtml(n.label)}</a>
          </td>`,
    )
    .join("");
  const social =
    m.socialLinks.length === 0
      ? ""
      : `<p style="margin:0 0 18px 0;font-size:13px;line-height:1.5;color:${C.ink};text-align:center;">${m.socialLinks
          .map(
            (s) =>
              `<a href="${escapeHtml(s.url)}" style="color:${C.ink};text-decoration:none;">${escapeHtml(s.label)}</a>`,
          )
          .join(
            " &nbsp;·&nbsp; ",
          )} &nbsp;·&nbsp; <a href="${m.domain}" style="color:${C.ink};text-decoration:none;">${escapeHtml(host)}</a></p>`;
  const fullAddress = m.addressLines.join(", ");
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:36px 28px 40px 28px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;margin:0 auto 24px auto;">
        <tr>${navCells}</tr>
      </table>
      <p style="margin:0 0 18px 0;font-family:Georgia,'Times New Roman',serif;font-size:20px;line-height:1.35;color:${C.navy};text-align:center;">${escapeHtml(m.slogan)}</p>
      ${social}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;margin:0 auto 16px auto;">
        <tr>
          <td align="center" style="border:1px solid ${C.navy};background:${C.white};text-align:center;">
            <a href="{{{unsubscribe_url}}}" style="display:inline-block;padding:12px 28px;min-height:44px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${C.navy};text-decoration:none;text-align:center;line-height:1.2;">Unsubscribe</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;font-size:11px;line-height:1.55;color:${C.muted};text-align:center;">${escapeHtml(fullAddress)}</p>
    </td>
  </tr>`;
}

type FixSpec = {
  nameSuffix: string;
  subject: string;
  preview: string;
  eyebrow: string;
  headline: string;
  support: string;
  secondary?: string;
  cta: string;
  path: string;
  mode: "items" | "welcome_collections" | "winback_hybrid";
  offerNz?: { code: string; percentLabel: string; detail: string };
  offerAu?: { code: string; percentLabel: string; detail: string };
};

function specsFor(m: Market): FixSpec[] {
  return [
    {
      nameSuffix: "First purchase #2",
      subject: "Building a routine that sticks",
      preview: "Consistency beats complexity.",
      eyebrow: "FIRST ORDER",
      headline: "Building a routine that sticks",
      support:
        "Consistency beats complexity. If these formulas are working for your routine, reorder anytime — or choose Subscribe &amp; save on the product page when you want automatic top-ups.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      mode: "items",
    },
    {
      nameSuffix: "Replenishment #1",
      subject: "Time to restock your formula?",
      preview: `${m.ship}.`,
      eyebrow: "RESTOCK",
      headline: "Time to restock?",
      support:
        "Based on a typical routine, you may be ready to restock. Reorder the same product, or browse neighbours if you want to adjust your stack.",
      secondary:
        "Timing is a planning guide from label servings — not a claim that you have run out.",
      cta: "REORDER YOUR PRODUCTS",
      path: "/collections/all",
      mode: "items",
    },
    {
      nameSuffix: "Replenishment #2",
      subject: "Still need a top-up?",
      preview: "Your products are ready when you are.",
      eyebrow: "RESTOCK",
      headline: "Still need a top-up?",
      support:
        "If you already reordered, you can ignore this. Otherwise your products are ready when you are.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      mode: "items",
    },
    {
      nameSuffix: "Welcome #1",
      subject: "Welcome to AlphaMens Lab",
      preview: "Your WELCOME10 code is inside.",
      eyebrow: "WELCOME",
      headline: "Find your starting point.",
      support:
        "Explore science-led formulas by goal — clear labels, premium actives, and routines that stay simple.",
      secondary:
        "Why AlphaMens Lab: transparent dosing, premium sourcing, and formulas built for consistency.",
      cta: "Explore all collections",
      path: "/collections/all",
      mode: "welcome_collections",
      // Popup success copy promises a welcome offer; per-store ACTIVE evergreen codes.
      offerNz: {
        code: "WELCOME10",
        percentLabel: "10% off",
        detail: "10% off one-time purchase products · Welcome offer",
      },
      offerAu: {
        code: "WELCOME10",
        percentLabel: "10% off",
        detail: "10% off one-time purchase products · Welcome offer",
      },
    },
    {
      nameSuffix: "Welcome #2",
      subject: "Simple routines. Premium formulas.",
      preview: "Curated collections to start your stack.",
      eyebrow: "WELCOME",
      headline: "Simple routines. Premium formulas.",
      support:
        "Not sure where to begin? Start with a collection that matches your goal — then pick one clear formula.",
      secondary:
        "Why choose these: science-led ingredients, readable labels, and purchase options that fit your routine.",
      cta: "Shop the range",
      path: "/collections/all",
      mode: "welcome_collections",
    },
    {
      nameSuffix: "Win-back #1",
      subject: "Your routine is ready when you are",
      preview: "Revisit your last order — or explore what’s next.",
      eyebrow: "COME BACK",
      headline: "Your routine is ready.",
      support:
        "It’s been a while. Here’s what you ordered last — plus collections worth another look.",
      cta: "Shop your favourites",
      path: "/collections/all",
      mode: "winback_hybrid",
    },
    {
      nameSuffix: "Win-back #2",
      subject: "A calm nudge back to your stack",
      preview: "A return code is waiting when you’re ready.",
      eyebrow: "COME BACK",
      headline: "Come back to what works.",
      support:
        m.label === "AU"
          ? "Revisit your last order — or browse curated collections — with 10% off your return code."
          : "Revisit your last order — or browse curated collections — with 20% off your return code.",
      cta: "Explore the range",
      path: "/collections/all",
      mode: "winback_hybrid",
      offerNz: {
        code: "WELCOMEBACK-EPX-JKX",
        percentLabel: "20% off",
        detail: "20% off one-time purchase products · One use per customer",
      },
      offerAu: {
        code: "WELCOMEBACK",
        percentLabel: "10% off",
        detail: "10% off one-time purchase products · One use per customer",
      },
    },
  ];
}

function buildHtml(m: Market, spec: FixSpec) {
  const offer = m.label === "NZ" ? spec.offerNz : spec.offerAu;
  const ctaHref = `${m.domain}${spec.path}`;
  const showItems = spec.mode === "items" || spec.mode === "winback_hybrid";
  const showCollections =
    spec.mode === "welcome_collections" || spec.mode === "winback_hybrid";
  const sectionEyebrow =
    spec.mode === "winback_hybrid"
      ? "Recommended collections"
      : "Explore by goal";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(
    spec.headline
      .replace(/\{\{[^}]+\}\}/g, "")
      .replace(/<[^>]+>/g, "")
      .trim() || m.brand,
  )}</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};border-collapse:collapse;">
<tr><td align="center" style="padding:20px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="width:600px;max-width:600px;margin:0 auto;border-collapse:collapse;background:${C.ivory};">
  ${logoHeader(m)}
  ${deepBlueHero(spec.eyebrow, spec.headline, spec.support)}
  ${showItems ? itemsBlock() : ""}
  ${
    spec.secondary
      ? `<tr><td align="center" style="background:${C.ivory};padding:12px 40px 0 40px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:${C.muted};text-align:center;">${spec.secondary}</td></tr>`
      : ""
  }
  ${showCollections ? collectionsBlockDynamic(sectionEyebrow) : ""}
  ${offer ? offerCodeBlock(offer) : ""}
  ${primaryCta(escapeHtml(spec.cta), ctaHref, m.ship)}
  ${promptFooter(m)}
</table>
</td></tr></table>
</body></html>`;
}

function buildText(m: Market, spec: FixSpec) {
  const offer = m.label === "NZ" ? spec.offerNz : spec.offerAu;
  const dynamicCols =
    spec.mode === "welcome_collections" || spec.mode === "winback_hybrid"
      ? [
          "{{#each recommended_collections}}",
          "{{title}}: {{why}}",
          "{{#each products}}  - {{title}} · {{priceLabel}} · {{url}}{{/each}}",
          "  Shop: {{url}}",
          "{{/each}}",
          "",
        ]
      : [];
  return [
    spec.headline.replace(/<[^>]+>/g, ""),
    "",
    spec.support.replace(/&amp;/g, "&"),
    "",
    ...(spec.mode === "items" || spec.mode === "winback_hybrid"
      ? ["{{#each items}}", "- {{title}} x{{quantity}}", "{{/each}}", ""]
      : []),
    ...dynamicCols,
    ...(offer
      ? [`Use code ${offer.code} · ${offer.percentLabel}`, offer.detail, ""]
      : []),
    `${spec.cta}: ${m.domain}${spec.path}`,
    m.ship,
    "",
    m.slogan,
    m.domain.replace("https://", ""),
    "Unsubscribe: {{{unsubscribe_url}}}",
    `${m.brand} | ${m.addressLines.join(", ")}`,
  ].join("\n");
}

function classifyHtml(html: string, m: Market) {
  const hasEach = html.includes("{{#each items}}");
  const hasRecommendedCollections = html.includes(
    "{{#each recommended_collections}}",
  );
  const productHandles = [...html.matchAll(/\/products\/([a-z0-9-]+)/gi)].map(
    (x) => x[1].toLowerCase(),
  );
  const collectionHandles = [...html.matchAll(/\/collections\/([a-z0-9-]+)/gi)]
    .map((x) => x[1].toLowerCase())
    .filter((h) => h !== "all");
  const uniqueProducts = [...new Set(productHandles)];
  const uniqueCollections = [...new Set(collectionHandles)];
  const hasForeignDomain =
    m.label === "NZ"
      ? /alphamenslab\.com\.au/i.test(html)
      : /alphamenslab\.co\.nz/i.test(html);
  const magteinOnlyHero =
    uniqueProducts.length === 1 && uniqueProducts[0] === "magnesium";
  return {
    hasEach,
    hasRecommendedCollections,
    uniqueProducts,
    uniqueCollections,
    hasForeignDomain,
    magteinOnlyHero,
  };
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const marketArg = process.argv
    .find((a) => a.startsWith("--market="))
    ?.split("=")[1]
    ?.toUpperCase();
  const selected = marketArg
    ? markets.filter((m) => m.label === marketArg)
    : markets;
  if (!selected.length) throw new Error(`Unknown --market=${marketArg}`);

  const service = getMessagingService();
  const pool = getPool();
  fs.mkdirSync(OUT, { recursive: true });

  const { rows: matchaBefore } = await pool.query(
    `SELECT count(*)::int AS templates FROM email_template WHERE store_id LIKE $1 AND deleted_at IS NULL`,
    [`${MATCHA_PREFIX}%`],
  );

  const catalogCache = new Map<
    string,
    { welcome: LiveCollection[]; winback: LiveCollection[] }
  >();
  for (const m of selected) {
    const welcome = await fetchLiveCollections(m, m.welcomeHandles, 3);
    const winback = await fetchLiveCollections(m, m.winbackHandles, 3);
    catalogCache.set(m.label, { welcome, winback });
    console.error(
      JSON.stringify({
        fetched: m.label,
        welcome: welcome.map((c) => ({
          handle: c.handle,
          products: c.products.map((p) => p.handle),
        })),
        winback: winback.map((c) => ({
          handle: c.handle,
          products: c.products.map((p) => p.handle),
        })),
      }),
    );
  }

  const updated: Array<Record<string, unknown>> = [];
  const failures: string[] = [];

  for (const m of selected) {
    const catalog = catalogCache.get(m.label)!;
    for (const spec of specsFor(m)) {
      const name = `${m.label} · ${spec.nameSuffix}`;
      const { rows } = await pool.query(
        `SELECT id, name FROM email_template
         WHERE deleted_at IS NULL AND store_id=$1 AND name=$2
         ORDER BY updated_at DESC LIMIT 1`,
        [m.storeId, name],
      );
      if (!rows[0]) {
        failures.push(`Missing template ${name}`);
        continue;
      }

      const collections =
        spec.mode === "welcome_collections"
          ? catalog.welcome
          : spec.mode === "winback_hybrid"
            ? catalog.winback
            : [];

      const offer = m.label === "NZ" ? spec.offerNz : spec.offerAu;
      const preview = (
        offer
          ? `Use code ${offer.code} for ${offer.percentLabel}.`
          : spec.preview
      ).replaceAll("__SHIP__", m.ship);
      const html = buildHtml(m, spec);
      const text = buildText(m, spec);
      const check = classifyHtml(html, m);

      if (check.magteinOnlyHero)
        failures.push(`${name}: Magtein-only product hero`);
      if (check.hasForeignDomain)
        failures.push(`${name}: store isolation broken`);
      if (!html.includes("#17263B") || !html.includes("#E1C795"))
        failures.push(`${name}: Prompt v4 colours missing`);
      if (spec.mode === "items" && !check.hasEach)
        failures.push(`${name}: expected {{#each items}}`);
      if (spec.mode === "items" && check.uniqueProducts.length > 0)
        failures.push(
          `${name}: FP/RP must not hardcode /products/ (got ${check.uniqueProducts.join(",")})`,
        );
      if (spec.mode === "welcome_collections") {
        if (check.hasEach)
          failures.push(`${name}: Welcome must not use items block`);
        if (!check.hasRecommendedCollections)
          failures.push(
            `${name}: Welcome needs {{#each recommended_collections}}`,
          );
        if (check.uniqueProducts.length > 0)
          failures.push(
            `${name}: Welcome must not hardcode /products/ (got ${check.uniqueProducts.join(",")})`,
          );
      }
      if (spec.mode === "winback_hybrid") {
        if (!check.hasEach)
          failures.push(`${name}: Win-back needs {{#each items}}`);
        if (!check.hasRecommendedCollections)
          failures.push(
            `${name}: Win-back needs {{#each recommended_collections}}`,
          );
        if (check.uniqueProducts.length > 0)
          failures.push(
            `${name}: Win-back must not hardcode /products/ outside merge tags (got ${check.uniqueProducts.join(",")})`,
          );
      }

      if (!dryRun) {
        await service.updateEmailTemplates({
          id: rows[0].id,
          html_content: html,
          text_content: text,
          preview_text: preview,
          subject: spec.subject,
          _publish: true,
        });
      }

      const sampleItems =
        spec.mode === "winback_hybrid"
          ? [
              {
                ...m.sampleItems[0],
                title: "N-ACETYL L-CYSTEINE (NAC)",
                handle: "nac",
                product_url: `${m.domain}/products/nac`,
                sku: "ALMLNAC",
              },
            ]
          : m.sampleItems;
      // Preview: simulate send-time enrichment with live catalog + exclude purchased.
      const previewCollections =
        spec.mode === "winback_hybrid"
          ? collections
              .map((col) => ({
                ...col,
                products: col.products.filter((p) => p.handle !== "nac"),
              }))
              .filter((col) => col.products.length > 0)
          : collections;
      const ctx: Record<string, unknown> = {
        first_name: "Alex",
        unsubscribe_url: `${m.domain}/account`,
        preferences_url: `${m.domain}/account`,
        store_url: m.domain,
        store_name: m.brand,
        email_logo_url: m.logoUrl,
        currency: m.currencyNote,
        checkout_url: `${m.domain}/cart`,
        items: sampleItems,
        recommended_collections: previewCollections,
      };
      const rendered = renderHandlebarsTemplate(html, ctx);
      const renderedCheck = classifyHtml(rendered, m);
      if (
        (spec.mode === "welcome_collections" ||
          spec.mode === "winback_hybrid") &&
        renderedCheck.uniqueProducts.length < 2
      ) {
        failures.push(
          `${name}: preview render produced <2 products (enrichment sample)`,
        );
      }
      if (
        spec.mode === "winback_hybrid" &&
        renderedCheck.uniqueProducts.includes("nac")
      ) {
        failures.push(
          `${name}: purchased SKU nac still appears in recommended rows`,
        );
      }
      const slug = `${m.label}-${spec.nameSuffix.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      const wrapped = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>body{margin:0;background:#D8CFC2;font-family:Arial,Helvetica,sans-serif}.meta{padding:12px 16px;background:#111;color:#fff;font-size:13px;line-height:1.45}.frame{width:600px;max-width:600px;margin:16px auto}</style>
</head><body>
<div class="meta"><strong>${name}</strong> · ${rows[0].id} · send-time personalization · Prompt v4<br>Subject: ${spec.subject}<br>Preview: ${preview}<br>Mode: ${spec.mode}<br>Sample collections: ${previewCollections.map((c) => c.handle).join(", ") || "—"}</div>
<div class="frame" id="email-frame">${rendered}</div>
</body></html>`;
      fs.writeFileSync(path.join(OUT, `${slug}.html`), wrapped);

      updated.push({
        name,
        id: rows[0].id,
        mode: spec.mode,
        collections: previewCollections.map((c) => c.handle),
        templateHardcodedProducts: check.uniqueProducts,
        previewProducts: renderedCheck.uniqueProducts,
        hasEach: check.hasEach,
        hasRecommendedCollections: check.hasRecommendedCollections,
        dryRun,
      });
    }
  }

  const storeIds = selected.map((m) => m.storeId);
  const { rows: auditRows } = await pool.query(
    `SELECT store_id, name, html_content
     FROM email_template
     WHERE deleted_at IS NULL AND store_id = ANY($1)
       AND name ~ '^(NZ|AU) · '
     ORDER BY store_id, name`,
    [storeIds],
  );

  const audit = auditRows.map((r) => {
    const label = String(r.name).startsWith("NZ") ? "NZ" : "AU";
    const m = markets.find((x) => x.label === label)!;
    const html = String(r.html_content ?? "");
    const c = classifyHtml(html, m);
    let status = "OK";
    if (c.magteinOnlyHero) status = "FAIL_MAGTEIN_ONLY";
    if (c.hasForeignDomain) status = "FAIL_ISOLATION";
    if (
      /Welcome #/.test(String(r.name)) &&
      (!c.hasRecommendedCollections || c.uniqueProducts.length > 0)
    )
      status = "FAIL_WELCOME_PERSONALIZATION";
    if (
      /Win-back #/.test(String(r.name)) &&
      (!c.hasEach ||
        !c.hasRecommendedCollections ||
        c.uniqueProducts.length > 0)
    )
      status = "FAIL_WINBACK_PERSONALIZATION";
    return {
      name: r.name,
      status,
      hasEach: c.hasEach,
      hasRecommendedCollections: c.hasRecommendedCollections,
      products: c.uniqueProducts,
      collections: c.uniqueCollections,
      foreignDomain: c.hasForeignDomain,
    };
  });

  const { rows: matchaAfter } = await pool.query(
    `SELECT count(*)::int AS templates FROM email_template WHERE store_id LIKE $1 AND deleted_at IS NULL`,
    [`${MATCHA_PREFIX}%`],
  );

  const codesCheck = auditRows
    .filter((r) => /Win-back #2|Abandoned cart #2/.test(String(r.name)))
    .map((r) => {
      const html = String(r.html_content ?? "");
      const codes = [
        ...html.matchAll(/\b(WELCOME10|CART10|WELCOMEBACK(?:-EPX-JKX)?)\b/g),
      ].map((x) => x[1]);
      return { name: r.name, codes: [...new Set(codes)] };
    });

  const report = {
    dryRun,
    design:
      "Welcome/Win-back use send-time {{#each recommended_collections}} (+ Win-back {{#each items}}). Worker rules+affinity excludes purchased SKUs. Cart/FP/RP stay event-dynamic.",
    updatedCount: updated.length,
    failures,
    matchaBefore: matchaBefore[0],
    matchaAfter: matchaAfter[0],
    matchaUnchanged:
      Number(matchaBefore[0]?.templates) === Number(matchaAfter[0]?.templates),
    updated,
    audit,
    codesCheck,
    failCount: audit.filter((a) => a.status !== "OK").length,
  };

  console.log(JSON.stringify(report, null, 2));
  if (failures.length || report.failCount > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
