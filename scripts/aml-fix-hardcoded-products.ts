/**
 * Fix Magtein-only hardcoded product cards in NZ+AU lifecycle templates.
 *
 * P0: First purchase #2 + Replenishment #1/#2 → {{#each items}} (no featured)
 * P1: Welcome #1/#2 + Win-back #1/#2 → multi-SKU featured set (Berberine / Creatine / Magtein)
 *
 * Does NOT flip delivery/flow status. Does NOT change discount codes.
 * Prompt v4 colours + store isolation preserved.
 *
 * Usage:
 *   DATABASE_URL=… ERMES_ENCRYPTION_KEY=… npx tsx scripts/aml-fix-hardcoded-products.ts
 *   … --dry-run
 *   … --market=NZ|AU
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

type Product = {
  title: string;
  benefit: string;
  priceLabel: string;
  imageUrl: string;
  path: string;
};

type Market = {
  storeId: string;
  label: "NZ" | "AU";
  brand: string;
  domain: string;
  supportEmail: string;
  addressLines: string[];
  slogan: string;
  navLinks: Array<{ label: string; path: string }>;
  socialLinks: Array<{ label: string; url: string }>;
  ship: string;
  currencyNote: string;
  logoUrl: string;
  featuredSet: Product[];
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
    supportEmail: "info@alphamenslab.co.nz",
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
    domain: "https://alphamenslab.com.au",
    supportEmail: "info@alphamenslab.com.au",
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

type FixSpec = {
  priority: "P0" | "P1";
  nameSuffix: string;
  subject: string;
  preview: string;
  eyebrow: string;
  headline: string;
  support: string;
  secondary?: string;
  cta: string;
  path: string;
  mode: "items" | "featured";
  offerNz?: { code: string; percentLabel: string; detail: string };
  offerAu?: { code: string; percentLabel: string; detail: string };
};

function specsFor(m: Market): FixSpec[] {
  return [
    {
      priority: "P0",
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
      priority: "P0",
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
      priority: "P0",
      nameSuffix: "Replenishment #2",
      subject: "Still need a top-up?",
      preview: "Your product page is ready when you are.",
      eyebrow: "RESTOCK",
      headline: "Still need a top-up?",
      support:
        "If you already reordered, you can ignore this. Otherwise your products are ready when you are.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      mode: "items",
    },
    {
      priority: "P1",
      nameSuffix: "Welcome #1",
      subject: "Welcome to AlphaMens Lab",
      preview: "Find your starting point.",
      eyebrow: "WELCOME",
      headline: "Find your starting point.",
      support:
        "Explore science-led formulas based on what you want to focus on.",
      secondary:
        "Start with one clear routine. Premium formulas. Clear labels.",
      cta: "Explore by goal",
      path: "/collections/all",
      mode: "featured",
    },
    {
      priority: "P1",
      nameSuffix: "Welcome #2",
      subject: "Simple routines. Premium formulas.",
      preview: "A calm next step for your stack.",
      eyebrow: "WELCOME",
      headline: "Simple routines. Premium formulas.",
      support:
        "Not sure where to begin? Our best sellers are a clean place to start — one benefit line and clear purchase options.",
      cta: "View best sellers",
      path: "/collections/all",
      mode: "featured",
    },
    {
      priority: "P1",
      nameSuffix: "Win-back #1",
      subject: "Your routine is ready when you are",
      preview: "Daily support for focus and recovery.",
      eyebrow: "COME BACK",
      headline: "Your routine is ready.",
      support:
        "It’s been a while. Whenever you’re ready, the same science-led formulas are here.",
      cta: "Shop your favourites",
      path: "/collections/all",
      mode: "featured",
    },
    {
      priority: "P1",
      nameSuffix: "Win-back #2",
      subject: "A calm nudge back to your stack",
      preview: "A return code is waiting when you’re ready.",
      eyebrow: "COME BACK",
      headline: "Come back to what works.",
      support:
        m.label === "AU"
          ? "Revisit best sellers with clear labels — and 10% off with your return code."
          : "Revisit best sellers with clear labels — and 20% off with your return code.",
      cta: "Explore the range",
      path: "/collections/all",
      mode: "featured",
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
  ${spec.mode === "items" ? itemsBlock() : ""}
  ${spec.mode === "featured" ? featuredSetBlock(m) : ""}
  ${
    spec.secondary
      ? `<tr><td align="center" style="background:${C.ivory};padding:8px 40px 0 40px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:${C.muted};text-align:center;">${spec.secondary}</td></tr>`
      : ""
  }
  ${offer ? offerCodeBlock(offer) : ""}
  ${primaryCta(escapeHtml(spec.cta), ctaHref, m.ship)}
  ${promptFooter(m)}
</table>
</td></tr></table>
</body></html>`;
}

function buildText(m: Market, spec: FixSpec) {
  const offer = m.label === "NZ" ? spec.offerNz : spec.offerAu;
  return [
    spec.headline.replace(/<[^>]+>/g, ""),
    "",
    spec.support.replace(/&amp;/g, "&"),
    "",
    ...(offer
      ? [`Use code ${offer.code} · ${offer.percentLabel}`, offer.detail, ""]
      : []),
    `${spec.cta}: ${m.domain}${spec.path}`,
    m.ship,
    "",
    m.slogan,
    m.domain.replace("https://", ""),
    "Unsubscribe: {{unsubscribe_url}}",
    `${m.brand} | ${m.addressLines.join(", ")}`,
  ].join("\n");
}

function classifyHtml(html: string, m: Market) {
  const hasEach = html.includes("{{#each items}}");
  const productPaths = [...html.matchAll(/\/products\/([a-z0-9-]+)/gi)].map(
    (x) => x[1].toLowerCase(),
  );
  const uniquePaths = [...new Set(productPaths)];
  const hasForeignDomain =
    m.label === "NZ"
      ? /alphamenslab\.com\.au/i.test(html)
      : /alphamenslab\.co\.nz/i.test(html);
  const magteinOnly =
    uniquePaths.length === 1 && uniquePaths[0] === "magnesium";
  const featuredSetOk =
    uniquePaths.includes("berberine") &&
    uniquePaths.includes("creatine") &&
    uniquePaths.includes("magnesium");
  return { hasEach, uniquePaths, hasForeignDomain, magteinOnly, featuredSetOk };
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

  const updated: Array<Record<string, unknown>> = [];
  const failures: string[] = [];

  for (const m of selected) {
    for (const spec of specsFor(m)) {
      const name = `${m.label} · ${spec.nameSuffix}`;
      const { rows } = await pool.query(
        `SELECT id, name, subject FROM email_template
         WHERE deleted_at IS NULL AND store_id=$1 AND name=$2
         ORDER BY updated_at DESC LIMIT 1`,
        [m.storeId, name],
      );
      if (!rows[0]) {
        failures.push(`Missing template ${name}`);
        continue;
      }

      const offer = m.label === "NZ" ? spec.offerNz : spec.offerAu;
      const preview = (
        offer
          ? `Use code ${offer.code} for ${offer.percentLabel}.`
          : spec.preview
      ).replaceAll("__SHIP__", m.ship);
      const html = buildHtml(m, spec);
      const text = buildText(m, spec);
      const check = classifyHtml(html, m);

      if (spec.mode === "items") {
        if (!check.hasEach || check.uniquePaths.length > 0) {
          failures.push(
            `${name}: P0 expected DYNAMIC items only (got paths=${check.uniquePaths.join(",") || "none"} each=${check.hasEach})`,
          );
        }
      } else {
        if (check.magteinOnly || !check.featuredSetOk) {
          failures.push(
            `${name}: P1 expected featured set berberine+creatine+magnesium (got ${check.uniquePaths.join(",")})`,
          );
        }
      }
      if (check.hasForeignDomain) {
        failures.push(`${name}: store isolation broken (foreign domain)`);
      }
      if (!html.includes("#17263B") || !html.includes("#E1C795")) {
        failures.push(`${name}: Prompt v4 colours missing`);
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
<div class="meta"><strong>${name}</strong> · ${rows[0].id} · ${spec.priority} fix · Prompt v4<br>Subject: ${spec.subject}<br>Preview: ${preview}<br>Mode: ${spec.mode}</div>
<div class="frame" id="email-frame">${rendered}</div>
</body></html>`;
      fs.writeFileSync(path.join(OUT, `${slug}.html`), wrapped);

      updated.push({
        priority: spec.priority,
        name,
        id: rows[0].id,
        mode: spec.mode,
        paths: check.uniquePaths,
        hasEach: check.hasEach,
        dryRun,
      });
    }
  }

  // Post-write DB audit for all NZ+AU lifecycle templates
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
    const isTarget =
      /First purchase #2|Replenishment #|Welcome #|Win-back #/.test(
        String(r.name),
      );
    let status = "OK";
    if (
      /First purchase #2|Replenishment #/.test(String(r.name)) &&
      (!c.hasEach || c.magteinOnly)
    ) {
      status = "FAIL";
    } else if (
      /Welcome #|Win-back #/.test(String(r.name)) &&
      (c.magteinOnly || (isTarget && !c.featuredSetOk && !c.hasEach))
    ) {
      status = "FAIL";
    }
    return {
      name: r.name,
      status,
      hasEach: c.hasEach,
      paths: c.uniquePaths,
      magteinOnly: c.magteinOnly,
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
        ...html.matchAll(/\b(CART10|WELCOMEBACK(?:-EPX-JKX)?)\b/g),
      ].map((x) => x[1]);
      return { name: r.name, codes: [...new Set(codes)] };
    });

  const report = {
    dryRun,
    updatedCount: updated.length,
    failures,
    matchaBefore: matchaBefore[0],
    matchaAfter: matchaAfter[0],
    matchaUnchanged:
      Number(matchaBefore[0]?.templates) === Number(matchaAfter[0]?.templates),
    updated,
    audit,
    codesCheck,
    failCount: audit.filter((a) => a.status === "FAIL").length,
  };

  console.log(JSON.stringify(report, null, 2));
  if (failures.length || report.failCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
