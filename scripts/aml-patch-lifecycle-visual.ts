/**
 * Patch NZ/AU lifecycle email templates to Prompt v4 visual system
 * (deep-blue hero #17263B / ivory #F8F5EF / gold #E1C795, white masthead,
 * centered 600px, horizontal footer nav, visible Unsubscribe button).
 * Does not flip delivery/flow status. Use --market=NZ|AU.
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
  /** Multi-SKU featured set — never Magtein-only */
  featuredSet: Array<{
    title: string;
    benefit: string;
    priceLabel: string;
    imageUrl: string;
    path: string;
  }>;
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
    ship: "Free NZ shipping on orders NZ$99+",
    stock: "NZ stock · Fast local delivery",
    currencyNote: "NZD",
    logoUrl:
      "https://alphamenslab.co.nz/cdn/shop/files/Alphamens_Lab__logo_2.pdf.png?v=1785217115&width=360",
    featuredSet: [
      {
        title: "Berberine",
        benefit: "Enteric sustained-release support for metabolic routines.",
        priceLabel: "From NZ$49.95",
        imageUrl:
          "https://alphamenslab.co.nz/cdn/shop/files/01-berberine-main.webp?v=1795945404&width=800",
        path: "/products/berberine",
      },
      {
        title: "Creatine Monohydrate",
        benefit: "A simple performance staple — clear label, clear dose.",
        priceLabel: "From NZ$24.95",
        imageUrl:
          "https://alphamenslab.co.nz/cdn/shop/files/creatine.png?v=1751849590&width=800",
        path: "/products/creatine",
      },
      {
        title: "Magtein® Magnesium L-Threonate",
        benefit: "Daily support for focus, calm and recovery.",
        priceLabel: "From NZ$68.95",
        imageUrl:
          "https://alphamenslab.co.nz/cdn/shop/files/01-magtein-main.webp?v=1795855140&width=800",
        path: "/products/magnesium",
      },
    ],
    sampleItems: [
      {
        title: "Berberine",
        variant_title: "One-time",
        quantity: 1,
        thumbnail:
          "https://alphamenslab.co.nz/cdn/shop/files/01-berberine-main.webp?v=1795945404&width=200",
        image_alt: "Berberine",
        product_url: "https://alphamenslab.co.nz/products/berberine",
        unit_price: "49.95",
        line_price: "49.95",
      },
      {
        title: "Creatine Monohydrate",
        quantity: 1,
        thumbnail:
          "https://alphamenslab.co.nz/cdn/shop/files/creatine.png?v=1751849590&width=200",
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
    featuredSet: [
      {
        title: "Berberine",
        benefit: "Enteric sustained-release support for metabolic routines.",
        priceLabel: "From A$39.95",
        imageUrl:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-berberine-main.webp?v=1795945732",
        path: "/products/berberine",
      },
      {
        title: "Creatine Monohydrate",
        benefit: "A simple performance staple — clear label, clear dose.",
        priceLabel: "From A$19.95",
        imageUrl:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-creatine-main.webp?v=1795855451",
        path: "/products/creatine",
      },
      {
        title: "Magtein® Magnesium L-Threonate",
        benefit: "Daily support for focus, calm and recovery.",
        priceLabel: "From A$54.95",
        imageUrl:
          "https://cdn.shopify.com/s/files/1/0623/6569/6230/files/01-magtein-main.webp?v=1796035481",
        path: "/products/magnesium",
      },
    ],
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

/** Prompt tokens */
const C = {
  navy: "#17263B",
  ivory: "#F8F5EF",
  gold: "#E1C795",
  page: "#EAE4DB",
  divider: "#D8CFC2",
  muted: "#6B6560",
  ink: "#3A3A3A",
  white: "#FFFFFF",
  navFill: "#EFEBE3",
  slash: "#8A9BB0",
};

function logoHeader(m: Market) {
  return `<tr>
    <td align="center" style="padding:24px 32px 20px 32px;background:${C.white};text-align:center;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;border-collapse:collapse;">
        <tr><td align="center" style="text-align:center;">
          <a href="${m.domain}" style="text-decoration:none;display:inline-block;">
            <img src="${m.logoUrl}" width="160" alt="${escapeHtml(m.brand)}" style="display:block;width:160px;height:auto;border:0;margin:0 auto;" />
          </a>
        </td></tr>
      </table>
    </td>
  </tr>`;
}

function deepBlueHero(eyebrow: string, headline: string, support: string) {
  return `<tr>
    <td align="center" style="background:${C.navy};padding:0;text-align:center;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>
          <td align="center" style="padding:40px 40px 44px 40px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 18px auto;border-collapse:collapse;">
              <tr><td align="center" style="text-align:center;">
                <svg width="48" height="28" viewBox="0 0 48 28" aria-hidden="true" style="display:block;margin:0 auto;">
                  <line x1="14" y1="26" x2="34" y2="2" stroke="${C.slash}" stroke-width="1.4"/>
                  <line x1="6" y1="26" x2="26" y2="2" stroke="${C.slash}" stroke-width="1.4"/>
                </svg>
              </td></tr>
            </table>
            <div style="margin:0 0 18px 0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${C.gold};font-weight:700;font-family:Arial,Helvetica,sans-serif;text-align:center;">${escapeHtml(eyebrow)}</div>
            <h1 style="margin:0 0 14px 0;font-family:Georgia,'Times New Roman',serif;font-size:40px;line-height:1.15;font-weight:400;color:${C.white};text-align:center;">${escapeHtml(headline)}</h1>
            <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:${C.white};text-align:center;">${support}</p>
          </td>
        </tr>
      </table>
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

function featuredSetBlock(m: Market) {
  const rows = m.featuredSet
    .map((p, idx) => {
      const url = `${m.domain}${p.path}`;
      const border =
        idx < m.featuredSet.length - 1
          ? `border-bottom:1px solid ${C.divider};`
          : "";
      return `<tr>
          <td width="88" valign="middle" align="center" style="padding:16px 12px 16px 16px;width:88px;text-align:center;${border}">
            <a href="${url}" style="text-decoration:none;"><img src="${p.imageUrl}" width="64" height="64" alt="${escapeHtml(p.title)}" style="display:block;width:64px;height:64px;object-fit:contain;border:0;margin:0 auto;background:${C.white};" /></a>
          </td>
          <td valign="middle" align="left" style="padding:16px 16px 16px 0;text-align:left;${border}">
            <p style="margin:0 0 4px 0;font-size:15px;line-height:1.35;color:${C.navy};font-weight:700;">${escapeHtml(p.title)}</p>
            <p style="margin:0 0 4px 0;font-size:12px;line-height:1.45;color:${C.muted};">${escapeHtml(p.benefit)}</p>
            <p style="margin:0;font-size:13px;color:${C.navy};font-weight:700;">${escapeHtml(p.priceLabel)}</p>
          </td>
        </tr>`;
    })
    .join("");
  return `<tr>
    <td align="center" style="background:${C.ivory};padding:12px 32px 4px 32px;font-family:Arial,Helvetica,sans-serif;text-align:center;">
      <table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0" align="center" style="width:536px;max-width:100%;margin:0 auto;border-collapse:collapse;border:1px solid ${C.divider};background:${C.white};">
        <tr>
          <td colspan="2" align="left" style="padding:14px 16px 4px 16px;text-align:left;">
            <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${C.gold};font-weight:700;">Popular formulas</div>
          </td>
        </tr>
        ${rows}
      </table>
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

/** Prompt-ref v4 footer: horizontal nav · slogan once · socials · Unsubscribe button · address */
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
            <a href="{{unsubscribe_url}}" style="display:inline-block;padding:12px 28px;min-height:44px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:${C.navy};text-decoration:none;text-align:center;line-height:1.2;">Unsubscribe</a>
          </td>
        </tr>
      </table>
      <p style="margin:0;font-size:11px;line-height:1.55;color:${C.muted};text-align:center;">${escapeHtml(fullAddress)}</p>
    </td>
  </tr>`;
}

function eyebrowFor(kind: Kind): string {
  switch (kind) {
    case "welcome":
      return "WELCOME";
    case "cart":
      return "SAVED CART";
    case "checkout":
      return "CHECKOUT";
    case "winback":
      return "COME BACK";
  }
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
    offer?: { code: string; percentLabel: string; detail: string };
  },
) {
  const fallbackCta = `${m.domain}${input.ctaPath.startsWith("/") ? input.ctaPath : `/${input.ctaPath}`}`;
  const ctaHref =
    input.kind === "cart" || input.kind === "checkout"
      ? `{{#if checkout_url}}{{checkout_url}}{{else}}${fallbackCta}{{/if}}`
      : fallbackCta;
  const showItems = input.kind === "cart" || input.kind === "checkout";
  const showFeatured = input.kind === "welcome" || input.kind === "winback";
  const ctaLabel =
    input.kind === "cart" || input.kind === "checkout"
      ? `${escapeHtml(input.ctaLabel)}&nbsp;&rarr;`
      : escapeHtml(input.ctaLabel);
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(input.headline.replace(/\{\{[^}]+\}\}/g, "").trim() || m.brand)}</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};border-collapse:collapse;">
<tr><td align="center" style="padding:20px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="width:600px;max-width:600px;margin:0 auto;border-collapse:collapse;background:${C.ivory};">
  ${logoHeader(m)}
  ${deepBlueHero(eyebrowFor(input.kind), input.headline, escapeHtml(input.support))}
  ${showItems ? itemsBlock() : ""}
  ${showFeatured ? featuredSetBlock(m) : ""}
  ${
    input.secondary
      ? `<tr><td align="center" style="background:${C.ivory};padding:8px 40px 0 40px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:${C.muted};text-align:center;">${escapeHtml(input.secondary)}</td></tr>`
      : ""
  }
  ${input.offer ? offerCodeBlock(input.offer) : ""}
  ${primaryCta(ctaLabel, ctaHref, m.ship)}
  ${promptFooter(m)}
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
  /** Evergreen codes — never invent; verify Admin ACTIVE per store before writing */
  offerNz?: { code: string; percentLabel: string; detail: string };
  offerAu?: { code: string; percentLabel: string; detail: string };
}> = [
  {
    nameSuffix: "Welcome #1",
    subject: "Welcome to AlphaMens Lab",
    preview: "Find your starting point.",
    // Prompt Welcome hero example
    headline: "Find your starting point.",
    support: () =>
      "Explore science-led formulas based on what you want to focus on.",
    cta: "Explore by goal",
    path: "/collections/all",
    kind: "welcome",
    secondary: () =>
      "Start with one clear routine. Premium formulas. Clear labels.",
  },
  {
    nameSuffix: "Welcome #2",
    subject: "Simple routines. Premium formulas.",
    preview: "A calm next step for your stack.",
    headline: "Simple routines. Premium formulas.",
    support: () =>
      "Not sure where to begin? Our best sellers are a clean place to start — one benefit line and clear purchase options.",
    cta: "View best sellers",
    path: "/collections/all",
    kind: "welcome",
  },
  {
    nameSuffix: "Abandoned cart #1",
    // Subject dynamic; H1 literal per prompt-ref-v4 / Prompt cart example
    subject: "Your {{itemStackLabel items}} stack is saved",
    preview: "Pick up where you left off.",
    headline: "Your cart is saved.",
    support: () => "Pick up where you left off.",
    cta: "Return to cart",
    path: "/cart",
    kind: "cart",
  },
  {
    nameSuffix: "Abandoned cart #2",
    subject: "Still thinking about {{itemStackLabel items}}?",
    preview: "Use code CART10 for 10% off.",
    headline: "Your cart is still here.",
    support: () => "Complete your order when you’re ready — use code CART10.",
    cta: "Return to cart",
    path: "/cart",
    kind: "cart",
    offerNz: {
      code: "CART10",
      percentLabel: "10% off",
      detail: "10% off one-time purchase products · Use code at checkout",
    },
    offerAu: {
      code: "CART10",
      percentLabel: "10% off",
      detail: "10% off one-time purchase products · Use code at checkout",
    },
  },
  {
    nameSuffix: "Abandoned checkout #1",
    subject: "Your {{itemStackLabel items}} checkout is open",
    preview: "One step left.",
    headline: "Your checkout is open.",
    support: () => "Complete it to lock in your routine essentials.",
    cta: "Continue checkout",
    path: "/checkout",
    kind: "checkout",
  },
  {
    nameSuffix: "Abandoned checkout #2",
    subject: "Finish your {{itemStackLabel items}} order",
    preview: "__SHIP__",
    headline: "Finish your order.",
    support: () => "We saved your progress. Continue when you’re ready.",
    cta: "Continue checkout",
    path: "/checkout",
    kind: "checkout",
  },
  {
    nameSuffix: "Win-back #1",
    subject: "Your routine is ready when you are",
    preview: "Daily support for focus and recovery.",
    headline: "Your routine is ready.",
    support: () =>
      "It’s been a while. Whenever you’re ready, the same science-led formulas are here.",
    cta: "Shop your favourites",
    path: "/collections/all",
    kind: "winback",
  },
  {
    nameSuffix: "Win-back #2",
    subject: "A calm nudge back to your stack",
    preview: "A return code is waiting when you’re ready.",
    headline: "Come back to what works.",
    support: (m) =>
      m.label === "AU"
        ? "Revisit best sellers with clear labels — and 10% off with your return code."
        : "Revisit best sellers with clear labels — and 20% off with your return code.",
    cta: "Explore the range",
    path: "/collections/all",
    kind: "winback",
    offerNz: {
      code: "WELCOMEBACK-EPX-JKX",
      percentLabel: "20% off",
      detail: "20% off one-time purchase products · One use per customer",
    },
    /** AU Admin ACTIVE · 10% one-use — not the NZ premade 20% string */
    offerAu: {
      code: "WELCOMEBACK",
      percentLabel: "10% off",
      detail: "10% off one-time purchase products · One use per customer",
    },
  },
];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const marketArg = process.argv
    .find((a) => a.startsWith("--market="))
    ?.split("=")[1]
    ?.toUpperCase();
  const onlyArg = process.argv
    .find((a) => a.startsWith("--only="))
    ?.split("=")[1]
    ?.toLowerCase();
  const selected = marketArg
    ? markets.filter((m) => m.label === marketArg)
    : markets;
  if (!selected.length) throw new Error(`Unknown --market=${marketArg}`);
  const specs = onlyArg
    ? SPECS.filter(
        (s) =>
          s.kind === onlyArg || s.nameSuffix.toLowerCase().includes(onlyArg),
      )
    : SPECS;
  if (!specs.length) throw new Error(`No SPECS matched --only=${onlyArg}`);

  fs.mkdirSync(OUT, { recursive: true });
  const service = getMessagingService();
  const pool = getPool();
  const updated: string[] = [];

  for (const m of selected) {
    for (const spec of specs) {
      const name = `${m.label} · ${spec.nameSuffix}`;
      const { rows } = await pool.query(
        `SELECT id, name FROM email_template
         WHERE deleted_at IS NULL AND store_id=$1 AND name=$2
         ORDER BY updated_at DESC LIMIT 1`,
        [m.storeId, name],
      );
      if (!rows[0]) throw new Error(`Missing template ${name}`);
      const offer =
        m.label === "NZ"
          ? spec.offerNz
          : m.label === "AU"
            ? spec.offerAu
            : undefined;
      const preview = (
        offer
          ? `Use code ${offer.code} for ${offer.percentLabel}.`
          : spec.preview
      ).replaceAll("__SHIP__", m.ship);
      const html = amlEmailHtml(m, {
        headline: spec.headline,
        support: spec.support(m),
        ctaLabel: spec.cta,
        ctaPath: spec.path,
        secondary: spec.secondary?.(m),
        kind: spec.kind,
        offer,
      });
      const text = [
        spec.headline,
        "",
        spec.support(m),
        "",
        ...(offer
          ? [`Use code ${offer.code} · ${offer.percentLabel}`, offer.detail, ""]
          : []),
        `${spec.cta}: ${m.domain}${spec.path}`,
        m.ship,
        "",
        ...m.navLinks.map((n) => `${n.label}: ${m.domain}${n.path}`),
        m.slogan,
        m.domain.replace("https://", ""),
        "Unsubscribe: {{unsubscribe_url}}",
        m.addressLines.join(", "),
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
<style>body{margin:0;background:#D8CFC2;font-family:Arial,Helvetica,sans-serif}.meta{padding:12px 16px;background:#111;color:#fff;font-size:13px;line-height:1.45}.frame{width:600px;max-width:600px;margin:16px auto}</style>
</head><body>
<div class="meta"><strong>${name}</strong> · ${rows[0].id} · Prompt v4 · delivery off<br>Subject: ${spec.subject}<br>Preview: ${preview}</div>
<div class="frame" id="email-frame">${rendered}</div>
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
      (html_content LIKE '%#17263B%') has_navy,
      (html_content LIKE '%#F8F5EF%') has_ivory,
      (html_content LIKE '%#E1C795%') has_gold,
      (html_content LIKE '%OUR PRODUCTS%') has_nav,
      (html_content LIKE '%Feel better. Perform better.%') has_slogan,
      (html_content LIKE '%instagram.com/alphamenslab%') has_instagram,
      (html_content LIKE '%facebook.com/profile.php?id=61559989541522%') has_facebook,
      (html_content LIKE '%{{unsubscribe_url}}%') has_unsub,
      (html_content LIKE '%Unsubscribe</a>%' AND html_content LIKE '%border:1px solid #17263B%') has_unsub_btn,
      (html_content LIKE '%Non-rural%') has_non_rural,
      (html_content LIKE '%CART10%') has_cart10,
      (html_content LIKE '%WELCOMEBACK-EPX-JKX%') has_welcomeback_epx,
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
    JSON.stringify(
      {
        updated: updated.length,
        markets: selected.map((m) => m.label),
        delivery,
        checks,
      },
      null,
      2,
    ),
  );
  await pool.end?.();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
