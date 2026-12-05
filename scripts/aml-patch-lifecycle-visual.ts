/**
 * Patch NZ/AU lifecycle email templates: market logo header + cart/checkout
 * product rows + welcome/winback featured product. Draft only; no delivery.
 */
import fs from "node:fs";
import path from "node:path";
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";
import { renderHandlebarsTemplate } from "../packages/core/src/render-template.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const OUT =
  "/cursor/stores/bc-01a22dd3-b2cc-7ea0-aa91-949fcca3c0b8/media/aml-lifecycle-previews";

type Market = {
  storeId: string;
  label: "NZ" | "AU";
  brand: string;
  /** Operating / storefront name from Ermes merchant settings (internal) */
  companyName: string;
  domain: string;
  supportEmail: string;
  /** Physical mailing address from live /pages/contact */
  addressLines: string[];
  /** Google Maps URL for address */
  mapUrl: string;
  slogan: string;
  /** Outline nav buttons: label + path on this market domain */
  navLinks: Array<{ label: string; path: string }>;
  /**
   * Real social profile URLs scraped from this market's site footer.
   * Empty when site only has placeholder # links (do not invent).
   */
  socialLinks: Array<{ label: string; url: string }>;
  ship: string;
  stock: string;
  currencyNote: string;
  logoUrl: string;
  featured: {
    title: string;
    benefit: string;
    priceLabel: string;
    imageUrl: string;
    path: string;
  };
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

type Kind = "welcome" | "cart" | "checkout" | "winback";

/**
 * Real socials recovered from brand-published contact HTML on Wayback
 * (NZ+AU /pages/contact snapshots 2023–2025). Live site icons are still href="#".
 * TikTok / YouTube: NOT FOUND — do not invent; ask Mason for URLs.
 */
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
    companyName: "AlphaMens Lab NZ",
    domain: "https://alphamenslab.co.nz",
    supportEmail: "info@alphamenslab.co.nz",
    addressLines: [
      "Level 26, HSBC Tower",
      "188 Quay Street",
      "Auckland CBD, New Zealand",
    ],
    mapUrl:
      "https://maps.google.com/?q=Level+26,+HSBC+Tower,+188+Quay+Street,+Auckland+CBD,+New+Zealand",
    slogan: "Feel better. Perform better.",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    ship: "Free shipping NZ$99+",
    stock: "NZ stock · Fast local delivery",
    currencyNote: "NZD",
    logoUrl:
      "https://alphamenslab.co.nz/cdn/shop/files/Alphamens_Lab__logo_2.pdf.png?v=1785217115&width=360",
    featured: {
      title: "Magtein® Magnesium L-Threonate",
      benefit: "Daily support for focus, calm and recovery.",
      priceLabel: "From NZ$68.95",
      imageUrl:
        "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/01-magtein-main.webp?v=1795855140",
      path: "/products/magnesium",
    },
    sampleItems: [
      {
        title: "Berberine",
        variant_title: "One-time",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/01-berberine-main.webp?v=1795945404",
        image_alt: "Berberine",
        product_url: "https://alphamenslab.co.nz/products/berberine",
        unit_price: "49.95",
        line_price: "49.95",
      },
      {
        title: "Creatine Monohydrate",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/01-creatine-main.webp?v=1795855279",
        image_alt: "Creatine Monohydrate",
        product_url: "https://alphamenslab.co.nz/products/creatine",
        unit_price: "24.95",
        line_price: "24.95",
      },
    ],
  },
  {
    storeId: AU,
    label: "AU",
    brand: "AlphaMens Lab",
    companyName: "AlphaMens Lab AU",
    domain: "https://alphamenslab.com.au",
    supportEmail: "info@alphamenslab.com.au",
    addressLines: [
      "Level 19, Chifley Tower",
      "2 Chifley Square",
      "NSW 2000 Australia",
    ],
    mapUrl:
      "https://maps.google.com/?q=Level+19,+Chifley+Tower,+2+Chifley+Square,+NSW+2000+Australia",
    slogan: "Feel better. Perform better.",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    ship: "Free shipping A$99+",
    stock: "AU stock · Fast local delivery",
    currencyNote: "AUD",
    logoUrl:
      "https://alphamenslab.com.au/cdn/shop/files/Alphamens_Lab__logo_2.pdf.avif?v=1786606476&width=360",
    featured: {
      title: "Magtein® Magnesium L-Threonate",
      benefit: "Daily support for focus, calm and recovery.",
      priceLabel: "From A$54.95",
      imageUrl:
        "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-magtein-main.webp?v=1796035481",
      path: "/products/magnesium",
    },
    sampleItems: [
      {
        title: "Berberine",
        variant_title: "One-time",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-berberine-main.webp?v=1795945732",
        image_alt: "Berberine",
        product_url: "https://alphamenslab.com.au/products/berberine",
        unit_price: "39.95",
        line_price: "39.95",
      },
      {
        title: "Creatine Monohydrate",
        quantity: 1,
        thumbnail:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-creatine-main.webp?v=1795855451",
        image_alt: "Creatine Monohydrate",
        product_url: "https://alphamenslab.com.au/products/creatine",
        unit_price: "19.95",
        line_price: "19.95",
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

function logoHeader(m: Market) {
  return `<tr><td align="center" style="padding:28px 32px 20px 32px;border-bottom:1px solid #D9D4CD;background:#FFFFFF;">
    <a href="${m.domain}" style="text-decoration:none;">
      <img src="${m.logoUrl}" width="180" alt="${escapeHtml(m.brand)}" style="display:block;width:180px;max-width:70%;height:auto;border:0;margin:0 auto;" />
    </a>
  </td></tr>`;
}

function itemsBlock() {
  return `<tr><td style="padding:0 32px 8px 32px;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
    {{#each items}}
    <tr>
      <td width="96" valign="top" style="padding:16px 12px 16px 0;border-top:1px solid #D9D4CD;width:96px;">
        {{#if thumbnail}}<a href="{{#if product_url}}{{product_url}}{{else}}{{../checkout_url}}{{/if}}"><img src="{{thumbnail}}" width="96" alt="{{#if image_alt}}{{image_alt}}{{else}}{{title}}{{/if}}" style="display:block;width:96px;height:auto;border:0;background:#F7F7F7;" /></a>{{/if}}
      </td>
      <td valign="top" style="padding:16px 8px;border-top:1px solid #D9D4CD;">
        <p style="margin:0 0 6px 0;font-size:15px;line-height:1.4;color:#111111;font-weight:700;">{{title}}</p>
        {{#if variant_title}}<p style="margin:0 0 6px 0;font-size:12px;line-height:1.4;color:#3A3A3A;">{{variant_title}}</p>{{/if}}
        <p style="margin:0;font-size:12px;line-height:1.4;color:#3A3A3A;">Qty {{quantity}}</p>
      </td>
      <td align="right" valign="top" style="padding:16px 0;border-top:1px solid #D9D4CD;white-space:nowrap;">
        <p style="margin:0;font-size:14px;line-height:1.4;color:#111111;font-weight:700;">{{formatCurrency line_price ../currency}}</p>
      </td>
    </tr>
    {{/each}}
  </table>
  </td></tr>`;
}

function featuredProductBlock(m: Market) {
  const url = `${m.domain}${m.featured.path}`;
  return `<tr><td style="padding:8px 32px 24px 32px;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #D9D4CD;background:#F7F7F7;">
      <tr>
        <td width="160" valign="top" style="padding:16px;width:160px;">
          <a href="${url}"><img src="${m.featured.imageUrl}" width="128" alt="${escapeHtml(m.featured.title)}" style="display:block;width:128px;height:auto;border:0;" /></a>
        </td>
        <td valign="middle" style="padding:16px 16px 16px 0;">
          <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#A69058;margin-bottom:8px;">Best Seller</div>
          <p style="margin:0 0 6px 0;font-size:16px;line-height:1.35;color:#111111;font-weight:700;">${escapeHtml(m.featured.title)}</p>
          <p style="margin:0 0 8px 0;font-size:13px;line-height:1.45;color:#3A3A3A;">${escapeHtml(m.featured.benefit)}</p>
          <p style="margin:0 0 14px 0;font-size:14px;color:#111111;font-weight:700;">${escapeHtml(m.featured.priceLabel)}</p>
          <a href="${url}" style="display:inline-block;padding:10px 18px;background:#111111;color:#FFFFFF;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:0.04em;">VIEW PRODUCT</a>
        </td>
      </tr>
    </table>
  </td></tr>`;
}

function outlineButton(label: string, href: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 10px auto;"><tr>
    <td align="center" style="border:1px solid #111111;border-radius:2px;">
      <a href="${href}" style="display:inline-block;padding:12px 28px;min-width:200px;font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#111111;text-decoration:none;text-align:center;">${escapeHtml(label)}</a>
    </td>
  </tr></table>`;
}

function socialIconSvg(label: string) {
  const common =
    'width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;border:0;"';
  switch (label.toLowerCase()) {
    case "instagram":
      return `<svg ${common} aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" stroke="#111111" stroke-width="1.8"/><circle cx="12" cy="12" r="4" stroke="#111111" stroke-width="1.8"/><circle cx="17.2" cy="6.8" r="1.1" fill="#111111"/></svg>`;
    case "facebook":
      return `<svg ${common} aria-hidden="true"><path fill="#111111" d="M14.2 8H17V4.4C16.2 4.1 15.1 4 14 4c-2.8 0-4.6 1.8-4.6 4.7V11H7v4h2.4v6h4.1v-6H16.5L17 11h-3.1V8.7c0-.8.2-1.3 1.3-1.3z"/></svg>`;
    case "tiktok":
      return `<svg ${common} aria-hidden="true"><path fill="#111111" d="M19 8.2c-1.5-.1-2.9-.7-4-1.7v7.1c0 2.8-2.3 5.1-5.1 5.1S4.8 16.4 4.8 13.6 7.1 8.5 9.9 8.5c.3 0 .6 0 .9.1v2.5c-.3-.1-.6-.2-.9-.2-1.4 0-2.6 1.2-2.6 2.7s1.2 2.7 2.6 2.7 2.6-1.2 2.6-2.7V3h2.4c.2 1.7 1.5 3.1 3.2 3.5v1.7z"/></svg>`;
    case "youtube":
      return `<svg ${common} aria-hidden="true"><path fill="#111111" d="M21.6 7.2c-.2-.9-.9-1.6-1.8-1.8C18.1 5 12 5 12 5s-6.1 0-7.8.4c-.9.2-1.6.9-1.8 1.8C2 9 2 12 2 12s0 3 .4 4.8c.2.9.9 1.6 1.8 1.8C5.9 19 12 19 12 19s6.1 0 7.8-.4c.9-.2 1.6-.9 1.8-1.8.4-1.8.4-4.8.4-4.8s0-3-.4-4.8zM10 15.2V8.8L15.5 12 10 15.2z"/></svg>`;
    default:
      return "";
  }
}

/** Waterdrop-style centered footer (case: media/aml-edm-system/footer-case-waterdrop-ref.png) */
function waterdropFooter(m: Market) {
  const host = m.domain.replace("https://", "");
  const nav = m.navLinks
    .map((n) => outlineButton(n.label, `${m.domain}${n.path}`))
    .join("");
  // Social icons only when real profile URLs exist (never invent / never use href="#")
  const social =
    m.socialLinks.length === 0
      ? ""
      : `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 18px auto;"><tr>${m.socialLinks
          .map((s) => {
            const icon = socialIconSvg(s.label);
            return `<td align="center" style="padding:0 12px;">
      <a href="${escapeHtml(s.url)}" style="color:#111111;text-decoration:none;" title="${escapeHtml(s.label)}" aria-label="${escapeHtml(s.label)}">${
        icon || escapeHtml(s.label)
      }</a>
    </td>`;
          })
          .join("")}</tr></table>`;
  // Single centered line: Brand | full address — plain text only (no map link)
  const fullAddress = m.addressLines.join(", ");
  return `<tr><td align="center" style="padding:36px 32px 40px 32px;font-family:Arial,Helvetica,sans-serif;border-top:1px solid #D9D4CD;background:#FFFFFF;">
    ${nav}
    <p style="margin:28px 0 22px 0;font-size:26px;line-height:1.25;font-weight:700;color:#111111;">${escapeHtml(m.slogan)}</p>
    ${social}
    <p style="margin:0 0 16px 0;font-size:14px;line-height:1.4;">
      <a href="${m.domain}" style="color:#111111;text-decoration:underline;">${escapeHtml(host)}</a>
    </p>
    <p style="margin:0 0 18px 0;font-size:13px;line-height:1.5;color:#3A3A3A;">
      Don't want to receive updates from ${escapeHtml(m.brand)} anymore?
      <a href="{{unsubscribe_url}}" style="color:#111111;text-decoration:underline;">Unsubscribe</a>
    </p>
    <p style="margin:0;font-size:12px;line-height:1.55;color:#111111;text-align:center;">${escapeHtml(m.brand)}&nbsp;|&nbsp;${escapeHtml(fullAddress)}</p>
  </td></tr>`;
}
function amlEmailHtml(
  m: Market,
  input: {
    headline: string;
    support: string;
    ctaLabel: string;
    ctaPath: string;
    secondary?: string;
    kind: Kind;
  },
) {
  const fallbackCta = `${m.domain}${input.ctaPath.startsWith("/") ? input.ctaPath : `/${input.ctaPath}`}`;
  const ctaHref =
    input.kind === "cart" || input.kind === "checkout"
      ? `{{#if checkout_url}}{{checkout_url}}{{else}}${fallbackCta}{{/if}}`
      : fallbackCta;
  const showItems = input.kind === "cart" || input.kind === "checkout";
  const showFeatured = input.kind === "welcome" || input.kind === "winback";
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(input.headline)}</title></head>
<body style="margin:0;padding:0;background:#F7F7F7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F7F7;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#FFFFFF;border:1px solid #D9D4CD;">
  ${logoHeader(m)}
  <tr><td style="padding:28px 32px 12px 32px;font-family:Arial,Helvetica,sans-serif;">
    <h1 style="margin:0 0 12px 0;font-size:28px;line-height:1.25;color:#111111;font-weight:700;">${escapeHtml(input.headline)}</h1>
    <p style="margin:0 0 20px 0;font-size:16px;line-height:1.5;color:#3A3A3A;">${escapeHtml(input.support)}</p>
  </td></tr>
  ${showItems ? itemsBlock() : ""}
  ${showFeatured ? featuredProductBlock(m) : ""}
  <tr><td style="padding:8px 32px 28px 32px;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="background:#111111;border-radius:4px;">
        <a href="${ctaHref}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;letter-spacing:0.04em;">${escapeHtml(input.ctaLabel)}</a>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:16px 32px;background:#EDE6DE;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#3A3A3A;">
    <strong style="color:#111111;">${escapeHtml(m.slogan)}</strong><br/>
    ${escapeHtml(m.ship)} · ${escapeHtml(m.stock)} · Premium science-led formula
  </td></tr>
  ${
    input.secondary
      ? `<tr><td style="padding:24px 32px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#3A3A3A;">${escapeHtml(input.secondary)}</td></tr>`
      : ""
  }
  ${waterdropFooter(m)}
</table>
</td></tr></table>
</body></html>`;
}
const SPECS: Array<{
  nameSuffix: string;
  subject: string;
  preview: string;
  headline: string;
  support: (m: Market) => string;
  cta: string;
  path: string;
  kind: Kind;
  secondary?: (m: Market) => string;
}> = [
  {
    nameSuffix: "Welcome #1",
    subject: "Welcome to AlphaMens Lab",
    preview: "Feel better. Perform better.",
    headline: "Feel better. Perform better.",
    support: () =>
      "Thanks for joining AlphaMens Lab. Explore science-led formulas for energy, focus and recovery — built for simple daily routines.",
    cta: "EXPLORE BEST SELLERS",
    path: "/collections/all",
    kind: "welcome",
    secondary: () =>
      "Start with one clear routine. Premium formulas. Clear labels. No fluff.",
  },
  {
    nameSuffix: "Welcome #2",
    subject: "Simple routines. Premium formulas.",
    preview: "A calm next step for your stack.",
    headline: "Simple routines. Premium formulas.",
    support: () =>
      "Not sure where to begin? Our best sellers are a clean place to start — one benefit line, clear purchase options, and trust cues you already see on the site.",
    cta: "VIEW BEST SELLERS",
    path: "/collections/all",
    kind: "welcome",
  },
  {
    nameSuffix: "Abandoned cart #1",
    // Dynamic via {{itemStackLabel items}} — items[].title from enrichItems/lineItems
    subject: "Your {{itemStackLabel items}} stack is saved",
    preview: "Science-led formulas. Ready when you are.",
    headline: "Your {{itemStackLabel items}} stack is saved",
    support: () =>
      "These science-led formulas are still in your bag — clear labels for everyday routines. Continue when you’re ready.",
    cta: "CONTINUE TO CART",
    path: "/cart",
    kind: "cart",
  },
  {
    nameSuffix: "Abandoned cart #2",
    subject: "Still thinking about {{itemStackLabel items}}?",
    preview: "__SHIP__.",
    headline: "{{itemStackLabel items}} — ready when you are",
    support: (m) =>
      `Complete your order with confidence. ${m.ship}. ${m.stock}.`,
    cta: "COMPLETE CHECKOUT",
    path: "/cart",
    kind: "cart",
  },
  {
    nameSuffix: "Abandoned checkout #1",
    subject: "Your {{itemStackLabel items}} checkout is open",
    preview: "One step left.",
    headline: "Your {{itemStackLabel items}} checkout is open",
    support: () =>
      "Your checkout is still open. Complete it to lock in your routine essentials.",
    cta: "COMPLETE ORDER",
    path: "/checkout",
    kind: "checkout",
  },
  {
    nameSuffix: "Abandoned checkout #2",
    subject: "Finish your {{itemStackLabel items}} order",
    preview: "__SHIP__",
    headline: "Finish your {{itemStackLabel items}} order",
    support: (m) =>
      `We saved your progress. ${m.ship}. Premium science-led formulas, ready to ship.`,
    cta: "RETURN TO CHECKOUT",
    path: "/checkout",
    kind: "checkout",
  },
  {
    nameSuffix: "Win-back #1",
    subject: "Your routine is ready when you are",
    preview: "Daily support for focus and recovery.",
    headline: "Daily support for better focus and recovery",
    support: () =>
      "It’s been a while. Whenever you’re ready, the same clean, science-led formulas are here for your routine.",
    cta: "SHOP NOW",
    path: "/collections/all",
    kind: "winback",
  },
  {
    nameSuffix: "Win-back #2",
    subject: "A calm nudge back to your stack",
    preview: "Best sellers, clear labels.",
    headline: "Come back to what works",
    support: () =>
      "Revisit best sellers with clear labels and straightforward benefits — no noise, just the routine.",
    cta: "EXPLORE BEST SELLERS",
    path: "/collections/all",
    kind: "winback",
  },
];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const marketArg = process.argv.find((a) => a.startsWith("--market="))?.split("=")[1]?.toUpperCase();
  const selected = marketArg
    ? markets.filter((m) => m.label === marketArg)
    : markets;
  if (!selected.length) throw new Error(`Unknown --market=${marketArg}`);

  fs.mkdirSync(OUT, { recursive: true });
  const service = getMessagingService();
  const pool = getPool();
  const updated: string[] = [];

  for (const m of selected) {
    for (const spec of SPECS) {
      const name = `${m.label} · ${spec.nameSuffix}`;
      const { rows } = await pool.query(
        `SELECT id, name FROM email_template
         WHERE deleted_at IS NULL AND store_id=$1 AND name=$2
         ORDER BY updated_at DESC LIMIT 1`,
        [m.storeId, name],
      );
      if (!rows[0]) throw new Error(`Missing template ${name}`);
      const preview = spec.preview.replaceAll("__SHIP__", m.ship);
      const html = amlEmailHtml(m, {
        headline: spec.headline,
        support: spec.support(m),
        ctaLabel: spec.cta,
        ctaPath: spec.path,
        secondary: spec.secondary?.(m),
        kind: spec.kind,
      });
      const text = [
        spec.headline,
        "",
        spec.support(m),
        "",
        `${spec.cta}: ${m.domain}${spec.path}`,
        "",
        ...m.navLinks.map((n) => `${n.label}: ${m.domain}${n.path}`),
        m.slogan,
        m.domain.replace("https://", ""),
        `Don't want to receive updates from ${m.brand} anymore? Unsubscribe: {{unsubscribe_url}}`,
        `${m.brand} | ${m.addressLines.join(", ")}`,
      ].join("\n");
      await service.updateEmailTemplates({
        id: rows[0].id,
        html_content: html,
        text_content: text,
        preview_text: preview,
        subject: spec.subject,
        _publish: true,
      });
      updated.push(`${m.label}:${name}:${rows[0].id}`);

      const ctx: Record<string, unknown> = {
        first_name: "Alex",
        unsubscribe_url: `${m.domain}/account`,
        preferences_url: `${m.domain}/account`,
        store_url: m.domain,
        store_name: m.brand,
        email_logo_url: m.logoUrl,
        currency: m.currencyNote,
        checkout_url: `${m.domain}/cart`,
        items: m.sampleItems,
      };
      const rendered = renderHandlebarsTemplate(html, ctx);
      const slug = `${m.label}-${spec.nameSuffix.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      const wrapped = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>body{margin:0;background:#f0f0f0;font-family:Arial,Helvetica,sans-serif}.meta{padding:12px 16px;background:#111;color:#fff;font-size:13px}.frame{max-width:640px;margin:16px auto}</style>
</head><body>
<div class="meta"><strong>${name}</strong> · ${rows[0].id}<br>Subject: ${spec.subject}<br>Preview: ${preview}</div>
<div class="frame">${rendered}</div>
</body></html>`;
      fs.writeFileSync(path.join(OUT, `${slug}.html`), wrapped);
    }
  }

  // index covers all markets always (existing PNG/HTML for unselected markets remain)
  const pngNames = SPECS.flatMap((s) =>
    markets.map((m) => {
      const slug = `${m.label}-${s.nameSuffix.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      return slug;
    }),
  );
  const cards = pngNames
    .map(
      (slug) => `<figure>
  <figcaption><a href="${slug}.png">${slug}.png</a> · <a href="${slug}.html">${slug}.html</a></figcaption>
  <a href="${slug}.png"><img src="${slug}.png" alt="${slug}" loading="lazy"></a>
</figure>`,
    )
    .join("\n");
  fs.writeFileSync(
    path.join(OUT, "index.html"),
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AML Lifecycle Email Previews</title>
<style>
body{margin:0;font-family:Arial,Helvetica,sans-serif;background:#f3f3f3;color:#111}
header{padding:20px 24px;background:#111;color:#fff}
header p{opacity:.75;margin:.4rem 0 0;font-size:14px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:20px;padding:20px}
figure{margin:0;background:#fff;border:1px solid #ddd;padding:10px}
figcaption{font-size:12px;margin-bottom:8px;word-break:break-all}
img{width:100%;height:auto;display:block;border:1px solid #eee}
</style></head><body>
<header><h1>AML Lifecycle Email Previews</h1>
<p>Logo · products · compliance footer · draft only · no send · ${new Date().toISOString()}</p></header>
<main>${cards}</main></body></html>`,
  );

  const storeIds = selected.map((m) => m.storeId);
  const { rows: delivery } = await pool.query(
    `SELECT name, delivery_enabled FROM ermes_store WHERE id = ANY($1)`,
    [storeIds],
  );
  const { rows: checks } = await pool.query(
    `
    SELECT CASE WHEN store_id=$1 THEN 'NZ' ELSE 'AU' END m, name,
      (html_content LIKE '%Alphamens_Lab__logo_2%') has_logo,
      (html_content LIKE '%OUR PRODUCTS%') has_nav,
      (html_content LIKE '%Feel better. Perform better.%') has_slogan,
      (html_content LIKE '%instagram.com/alphamenslab%') has_instagram,
      (html_content LIKE '%facebook.com/profile.php?id=61559989541522%') has_facebook,
      (html_content LIKE '%Don''t want to receive updates%') has_unsub_phrase,
      (html_content LIKE '%{{unsubscribe_url}}%') has_unsub,
      (html_content LIKE '%Quay Street%' OR html_content LIKE '%Chifley Square%') has_address,
      (html_content LIKE '%AlphaMens Lab NZ%' OR html_content LIKE '%AlphaMens Lab AU%') has_market_suffix,
      (html_content LIKE '%alphamenslab.co.nz%' AND html_content LIKE '%alphamenslab.com.au%') mixed_domain
    FROM email_template
    WHERE deleted_at IS NULL AND store_id = ANY($2)
      AND name ~ '^(NZ|AU) · (Welcome|Abandoned cart|Abandoned checkout|Win-back)'
    ORDER BY 1, name`,
    [NZ, storeIds],
  );

  console.log(
    JSON.stringify({ updated: updated.length, markets: selected.map((m) => m.label), delivery, checks }, null, 2),
  );
  await pool.end?.();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
