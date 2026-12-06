/**
 * AML NZ/AU · expand lifecycle beyond the core 4:
 * First Purchase · Replenishment (45d ASSUMPTION) · Sunset
 *
 * - Creates segments + Prompt-v4 templates + flows
 * - NZ: activate flows after self-test (delivery already on from prior go-live)
 * - AU: draft only; never enable AU delivery
 * - Matchá: never touched
 * - No invented discount codes (C2: First Purchase / Replenishment / Sunset = no dedicated ACTIVE codes)
 *
 * Usage:
 *   DATABASE_URL=… ERMES_ENCRYPTION_KEY=… npx tsx scripts/aml-expand-lifecycle-flows.ts
 *   … --dry-run
 *   … --activate-nz=false   # keep NZ new flows draft
 */
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

import { renderHandlebarsTemplate } from "../packages/core/src/render-template.ts";

type MessagingService = {
  listEmailSegments: (filter?: Record<string, unknown>) => Promise<AnyRow[]>;
  createEmailSegments: (rows: AnyRow[]) => Promise<AnyRow[]>;
  updateEmailSegments: (row: AnyRow) => Promise<unknown>;
  listEmailTemplates: (filter?: Record<string, unknown>) => Promise<AnyRow[]>;
  createEmailTemplates: (rows: AnyRow[]) => Promise<AnyRow[]>;
  updateEmailTemplates: (row: AnyRow) => Promise<unknown>;
  listEmailFlows: (filter?: Record<string, unknown>) => Promise<AnyRow[]>;
  createEmailFlows: (rows: AnyRow[]) => Promise<AnyRow[]>;
  updateEmailFlows: (row: AnyRow) => Promise<unknown>;
  refreshEmailSegmentMembers: (id: string) => Promise<{ count?: number }>;
};
type AnyRow = Record<string, unknown> & {
  id?: string;
  name?: string;
  deleted_at?: unknown;
};
type PgPool = {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
  end?: () => Promise<void>;
};

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const MATCHA_PREFIX = "store_56";
const OUT =
  "/cursor/stores/bc-01a22dd3-b2cc-7ea0-aa91-949fcca3c0b8/media/aml-lifecycle-previews";

const dryRun = process.argv.includes("--dry-run");
const activateNz = !process.argv.includes("--activate-nz=false");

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
  senderName: string;
  senderEmail: string;
  /** Multi-SKU featured set for brand emails — never a single Magtein-only card */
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
    senderName: "AlphaMens Lab NZ",
    senderEmail: "info@alphamenslab.co.nz",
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
    senderName: "AlphaMens Lab AU",
    senderEmail: "info@alphamenslab.com.au",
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
    ],
  },
];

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

type Kind = "first_purchase" | "replenishment" | "sunset";

function sid(prefix: string) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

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
            <h1 style="margin:0 0 14px 0;font-family:Georgia,'Times New Roman',serif;font-size:40px;line-height:1.15;font-weight:400;color:${C.white};text-align:center;">${headline}</h1>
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
            {{#if thumbnail}}<a href="{{#if product_url}}{{product_url}}{{else}}{{../store_url}}{{/if}}" style="text-decoration:none;"><img src="{{thumbnail}}" width="64" height="64" alt="{{#if image_alt}}{{image_alt}}{{else}}{{title}}{{/if}}" style="display:block;width:64px;height:64px;object-fit:contain;border:0;background:${C.white};" /></a>{{/if}}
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
      <p style="margin:0;font-size:11px;line-height:1.55;color:${C.muted};text-align:center;">${escapeHtml(m.brand)}&nbsp;|&nbsp;${escapeHtml(fullAddress)}</p>
    </td>
  </tr>`;
}

function eyebrowFor(kind: Kind): string {
  switch (kind) {
    case "first_purchase":
      return "FIRST ORDER";
    case "replenishment":
      return "RESTOCK";
    case "sunset":
      return "QUICK CHECK";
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
    showItems?: boolean;
    showFeatured?: boolean;
  },
) {
  const fallbackCta = `${m.domain}${input.ctaPath.startsWith("/") ? input.ctaPath : `/${input.ctaPath}`}`;
  const showItems = Boolean(input.showItems);
  const showFeatured = Boolean(input.showFeatured);
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(input.headline.replace(/<[^>]+>/g, "").trim() || m.brand)}</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};border-collapse:collapse;">
<tr><td align="center" style="padding:20px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center" style="width:600px;max-width:600px;margin:0 auto;border-collapse:collapse;background:${C.ivory};">
  ${logoHeader(m)}
  ${deepBlueHero(eyebrowFor(input.kind), input.headline, input.support)}
  ${showItems ? itemsBlock() : ""}
  ${showFeatured ? featuredSetBlock(m) : ""}
  ${
    input.secondary
      ? `<tr><td align="center" style="background:${C.ivory};padding:8px 40px 0 40px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:${C.muted};text-align:center;">${input.secondary}</td></tr>`
      : ""
  }
  ${primaryCta(escapeHtml(input.ctaLabel), fallbackCta, m.ship)}
  ${promptFooter(m)}
</table>
</td></tr></table>
</body></html>`;
}

type TplSpec = {
  key: string;
  nameSuffix: string;
  subject: string;
  preview: string;
  headline: string;
  support: string;
  secondary?: string;
  cta: string;
  path: string;
  kind: Kind;
  showItems?: boolean;
  showFeatured?: boolean;
};

function templateSpecs(m: Market): TplSpec[] {
  return [
    {
      key: "fp1",
      nameSuffix: "First purchase #1",
      subject: "Thanks — here’s a simple way to start",
      preview: "Clear labels. Simple daily use.",
      headline: "Thanks — start simple",
      support:
        "Keep it simple: follow the label, stay consistent for a few weeks, and give the routine time.",
      secondary:
        "If you ordered more than one product, start with the one that matches your top priority.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      kind: "first_purchase",
      showItems: true,
      showFeatured: false,
    },
    {
      key: "fp2",
      nameSuffix: "First purchase #2",
      subject: "Building a routine that sticks",
      preview: "Consistency beats complexity.",
      headline: "Building a routine that sticks",
      support:
        "Consistency beats complexity. If these formulas are working for your routine, reorder anytime — or choose Subscribe &amp; save on the product page when you want automatic top-ups.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      kind: "first_purchase",
      showItems: true,
      showFeatured: false,
    },
    {
      key: "rp1",
      nameSuffix: "Replenishment #1",
      subject: "Time to restock your formula?",
      preview: `${m.ship}.`,
      headline: "Time to restock?",
      support:
        "Based on a typical routine, you may be ready to restock. Reorder the same product, or browse neighbours if you want to adjust your stack.",
      secondary:
        "Timing is a planning guide from label servings — not a claim that you have run out.",
      cta: "REORDER YOUR PRODUCTS",
      path: "/collections/all",
      kind: "replenishment",
      showItems: true,
      showFeatured: false,
    },
    {
      key: "rp2",
      nameSuffix: "Replenishment #2",
      subject: "Still need a top-up?",
      preview: "Your product page is ready when you are.",
      headline: "Still need a top-up?",
      support:
        "If you already reordered, you can ignore this. Otherwise your products are ready when you are.",
      cta: "VIEW YOUR PRODUCTS",
      path: "/collections/all",
      kind: "replenishment",
      showItems: true,
      showFeatured: false,
    },
    {
      key: "ss1",
      nameSuffix: "Sunset #1",
      subject: "Still want emails from AlphaMens Lab?",
      preview: "One click either way.",
      headline: "Still want emails from us?",
      support:
        "We haven’t seen a recent order from you, so we wanted to check: would you still like routine tips and product updates from AlphaMens Lab?",
      secondary:
        "If yes, you’re all set. If not, you can unsubscribe below — no hard feelings.",
      cta: "KEEP ME UPDATED",
      path: "/collections/all",
      kind: "sunset",
      showFeatured: false,
    },
  ];
}

function emailStep(opts: {
  stepId: string;
  name: string;
  templateId: string;
  subject: string;
  preview: string;
  market: Market;
  skip?: string[];
}) {
  return {
    type: "email" as const,
    step_id: opts.stepId,
    name: opts.name,
    step_status: "live" as const,
    template_id: opts.templateId,
    subject_override: opts.subject,
    preview_text_override: opts.preview,
    sender_name_override: opts.market.senderName,
    sender_email_override: opts.market.senderEmail,
    skip_recently_emailed: true,
    skip_recently_emailed_hours: 16,
    ...(opts.skip?.length
      ? { skip_if_event_types_since_start: opts.skip }
      : {}),
    enable_utm: true,
    utm_source: "email",
    utm_medium: "flow",
  };
}

function delay(stepId: string, duration: number, unit: "hours" | "days") {
  return { type: "delay" as const, step_id: stepId, duration, unit };
}

function orderedCondition(stepId: string, falseBranch: unknown[]) {
  return {
    type: "condition" as const,
    step_id: stepId,
    name: "Has placed another order?",
    check_event_types_since_start: ["order.placed"],
    exclude_trigger_order: true,
    true_branch: [],
    false_branch: falseBranch,
  };
}

async function upsertSegment(
  service: MessagingService,
  input: {
    storeId: string;
    name: string;
    description: string;
    rules: unknown;
  },
) {
  const existing = (
    await service.listEmailSegments({ store_id: input.storeId })
  )
    .filter((s) => !s.deleted_at)
    .find((s) => String(s.name) === input.name);
  if (existing) {
    await service.updateEmailSegments({
      id: existing.id,
      description: input.description,
      status: "active",
      rules: input.rules,
    });
    return String(existing.id);
  }
  if (dryRun) return sid("emseg");
  const [row] = await service.createEmailSegments([
    {
      id: sid("emseg"),
      store_id: input.storeId,
      name: input.name,
      description: input.description,
      status: "active",
      rules: input.rules,
    },
  ]);
  return String(row.id);
}

async function upsertTemplate(
  service: MessagingService,
  m: Market,
  spec: TplSpec,
) {
  const name = `${m.label} · ${spec.nameSuffix}`;
  const html = amlEmailHtml(m, {
    headline: spec.headline,
    support: spec.support,
    ctaLabel: spec.cta,
    ctaPath: spec.path,
    secondary: spec.secondary,
    kind: spec.kind,
    showItems: spec.showItems,
    showFeatured: spec.showFeatured,
  });
  const text = [
    spec.headline.replace(/<[^>]+>/g, ""),
    "",
    spec.support.replace(/&amp;/g, "&"),
    "",
    `${spec.cta}: ${m.domain}${spec.path}`,
    m.ship,
    "",
    m.slogan,
    m.domain.replace("https://", ""),
    "Unsubscribe: {{unsubscribe_url}}",
    `${m.brand} | ${m.addressLines.join(", ")}`,
  ].join("\n");

  const existing = (await service.listEmailTemplates({ store_id: m.storeId }))
    .filter((t) => !t.deleted_at)
    .find((t) => String(t.name) === name);

  if (dryRun) {
    return { id: existing ? String(existing.id) : sid("emtpl"), name, html };
  }

  if (existing) {
    await service.updateEmailTemplates({
      id: existing.id,
      subject: spec.subject,
      preview_text: spec.preview,
      html_content: html,
      text_content: text,
      is_active: true,
      category: "flow",
      _publish: true,
    });
    return { id: String(existing.id), name, html };
  }

  const [created] = await service.createEmailTemplates([
    {
      id: sid("emtpl"),
      store_id: m.storeId,
      name,
      subject: spec.subject,
      preview_text: spec.preview,
      html_content: html,
      text_content: text,
      category: "flow",
      is_active: true,
    },
  ]);
  return { id: String(created.id), name, html };
}

async function upsertFlow(
  service: MessagingService,
  input: Record<string, unknown> & { store_id: string; name: string },
) {
  const existing = (await service.listEmailFlows({ store_id: input.store_id }))
    .filter((f) => !f.deleted_at)
    .find((f) => String(f.name) === input.name);
  if (dryRun) {
    return {
      id: existing ? String(existing.id) : sid("emflow"),
      name: input.name,
    };
  }
  if (existing) {
    await service.updateEmailFlows({
      id: existing.id,
      ...input,
      _publish: true,
    });
    return { id: String(existing.id), name: input.name };
  }
  const [created] = await service.createEmailFlows([
    {
      id: sid("emflow"),
      ...input,
    },
  ]);
  return { id: String(created.id), name: String(created.name) };
}

function writePreview(
  m: Market,
  spec: TplSpec,
  templateId: string,
  html: string,
) {
  fs.mkdirSync(OUT, { recursive: true });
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
  const wrapped = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${m.label} · ${spec.nameSuffix}</title>
<style>body{margin:0;background:#D8CFC2;font-family:Arial,Helvetica,sans-serif}.meta{padding:12px 16px;background:#111;color:#fff;font-size:13px;line-height:1.45}.frame{width:600px;max-width:600px;margin:16px auto}</style>
</head><body>
<div class="meta"><strong>${m.label} · ${spec.nameSuffix}</strong> · ${templateId} · Prompt v4 · expansion<br>Subject: ${spec.subject}<br>Preview: ${spec.preview}</div>
<div class="frame" id="email-frame">${rendered}</div>
</body></html>`;
  fs.writeFileSync(path.join(OUT, `${slug}.html`), wrapped);
  return slug;
}

async function writeAllPreviewsOffline() {
  fs.mkdirSync(OUT, { recursive: true });
  const slugs: string[] = [];
  for (const m of markets) {
    for (const spec of templateSpecs(m)) {
      const html = amlEmailHtml(m, {
        headline: spec.headline,
        support: spec.support,
        ctaLabel: spec.cta,
        ctaPath: spec.path,
        secondary: spec.secondary,
        kind: spec.kind,
        showItems: spec.showItems,
        showFeatured: spec.showFeatured,
      });
      slugs.push(writePreview(m, spec, "preview-only", html));
    }
  }
  console.log(JSON.stringify({ previewOnly: true, slugs }, null, 2));
}

async function main() {
  if (process.argv.includes("--preview-only")) {
    await writeAllPreviewsOffline();
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const { getMessagingService } = await import("../packages/db/src/service.ts");
  const { getPool } = await import("../packages/db/src/client.ts");
  const service = getMessagingService() as unknown as MessagingService;
  const pool = getPool() as unknown as PgPool;

  // Guard: Matchá row counts must stay untouched (we never filter by Matchá store).
  const { rows: matchaBefore } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM email_flow WHERE store_id LIKE $1 AND deleted_at IS NULL) flows,
       (SELECT count(*)::int FROM email_template WHERE store_id LIKE $1 AND deleted_at IS NULL) templates,
       (SELECT count(*)::int FROM email_segment WHERE store_id LIKE $1 AND deleted_at IS NULL) segments`,
    [`${MATCHA_PREFIX}%`],
  );

  const report: Record<string, unknown> = {
    dryRun,
    activateNz,
    matchaBefore: matchaBefore[0],
    markets: {},
  };

  for (const m of markets) {
    const bag: Record<string, string> = {};
    const status = m.label === "NZ" && activateNz ? "active" : "draft";

    const segFirst = await upsertSegment(service, {
      storeId: m.storeId,
      name: `${m.label} · First purchase · 0–14d`,
      description:
        "Subscribed buyers with order_count=1 and last_order_at within 14 days",
      rules: {
        match: "all",
        conditions: [
          { field: "subscribed", operator: "equals", value: true },
          {
            field: "properties.order_count",
            operator: "equals",
            value: 1,
          },
          {
            field: "properties.last_order_at",
            operator: "within_days",
            value: 14,
          },
        ],
      },
    });
    const segReplenish = await upsertSegment(service, {
      storeId: m.storeId,
      name: `${m.label} · Replenishment due · 45d+`,
      description:
        "ASSUMPTION generic 45d: subscribed buyers whose last_order_at is older than 45 days (SKU median TBD)",
      rules: {
        match: "all",
        conditions: [
          { field: "subscribed", operator: "equals", value: true },
          {
            field: "properties.order_count",
            operator: "greater_than",
            value: 0,
          },
          {
            field: "properties.last_order_at",
            operator: "older_than_days",
            value: 45,
          },
        ],
      },
    });
    const segSunset = await upsertSegment(service, {
      storeId: m.storeId,
      name: `${m.label} · Sunset candidates · 180d+ no buy`,
      description:
        "ASSUMPTION proxy without engagement fields: subscribed + last_order_at older than 180d (or never — see note). Buyers-only until non-buyer signup age is reliable.",
      rules: {
        match: "all",
        conditions: [
          { field: "subscribed", operator: "equals", value: true },
          {
            field: "properties.order_count",
            operator: "greater_than",
            value: 0,
          },
          {
            field: "properties.last_order_at",
            operator: "older_than_days",
            value: 180,
          },
        ],
      },
    });

    const previewSlugs: string[] = [];
    for (const spec of templateSpecs(m)) {
      const tpl = await upsertTemplate(service, m, spec);
      bag[spec.key] = tpl.id;
      previewSlugs.push(writePreview(m, spec, tpl.id, tpl.html));
    }

    const fpSteps = [
      delay("delay_fp_1", 1, "days"),
      emailStep({
        stepId: "email_fp_1",
        name: "First purchase #1",
        templateId: bag.fp1,
        subject: "Thanks — here’s a simple way to start",
        preview: "Clear labels. Simple daily use.",
        market: m,
      }),
      delay("delay_fp_2", 6, "days"),
      emailStep({
        stepId: "email_fp_2",
        name: "First purchase #2",
        templateId: bag.fp2,
        subject: "Building a routine that sticks",
        preview: "Consistency beats complexity.",
        market: m,
      }),
    ];

    const rpSteps = [
      delay("delay_rp_1", 45, "days"),
      orderedCondition("cond_rp_ordered", [
        emailStep({
          stepId: "email_rp_1",
          name: "Replenishment #1",
          templateId: bag.rp1,
          subject: "Time to restock your formula?",
          preview: m.ship,
          market: m,
          skip: ["order.placed"],
        }),
        delay("delay_rp_2", 5, "days"),
        orderedCondition("cond_rp_ordered_2", [
          emailStep({
            stepId: "email_rp_2",
            name: "Replenishment #2",
            templateId: bag.rp2,
            subject: "Still need a top-up?",
            preview: "Your product page is ready when you are.",
            market: m,
            skip: ["order.placed"],
          }),
        ]),
      ]),
    ];

    const ssSteps = [
      emailStep({
        stepId: "email_ss_1",
        name: "Sunset #1",
        templateId: bag.ss1,
        subject: "Still want emails from AlphaMens Lab?",
        preview: "One click either way.",
        market: m,
        skip: ["order.placed"],
      }),
    ];

    const fp = await upsertFlow(service, {
      store_id: m.storeId,
      name: `${m.label} · First purchase · nurture`,
      description: "Post first order education · no discount code · Prompt v4",
      status,
      message_kind: "marketing",
      trigger_event: "order.placed",
      trigger_conditions: [
        { field: "subscriber.order_count", operator: "equals", value: "1" },
      ],
      trigger_delay_hours: 0,
      reentry_mode: "never",
      tags: ["aml", "lifecycle", "first-purchase"],
      steps: fpSteps,
    });

    const rp = await upsertFlow(service, {
      store_id: m.storeId,
      name: `${m.label} · Replenishment · ~45d`,
      description:
        "ASSUMPTION 45d generic restock reminder · no code · stops on repurchase",
      status,
      message_kind: "marketing",
      trigger_event: "order.placed",
      trigger_conditions: [],
      trigger_delay_hours: 0,
      reentry_mode: "after_duration",
      reentry_duration: 60,
      reentry_unit: "days",
      tags: ["aml", "lifecycle", "replenishment"],
      steps: rpSteps,
    });

    const ss = await upsertFlow(service, {
      store_id: m.storeId,
      name: `${m.label} · Sunset · preference check`,
      description:
        "180d+ no-buy preference check · trigger customer.sunset (emitter follow-up) · no code",
      status,
      message_kind: "marketing",
      trigger_event: "customer.sunset",
      trigger_conditions: [],
      trigger_delay_hours: 0,
      reentry_mode: "never",
      tags: ["aml", "lifecycle", "sunset"],
      steps: ssSteps,
    });

    // Refresh segment counts when API supports it
    let counts: Record<string, number | null> = {
      first: null,
      replenish: null,
      sunset: null,
    };
    if (!dryRun) {
      try {
        const c1 = await service.refreshEmailSegmentMembers(segFirst);
        const c2 = await service.refreshEmailSegmentMembers(segReplenish);
        const c3 = await service.refreshEmailSegmentMembers(segSunset);
        counts = {
          first: Number((c1 as { count?: number })?.count ?? null),
          replenish: Number((c2 as { count?: number })?.count ?? null),
          sunset: Number((c3 as { count?: number })?.count ?? null),
        };
      } catch (err) {
        counts = {
          first: null,
          replenish: null,
          sunset: null,
          error: String(err),
        } as never;
      }
    }

    report.markets = {
      ...(report.markets as object),
      [m.label]: {
        status,
        segments: {
          first_purchase_0_14d: segFirst,
          replenishment_due_45d: segReplenish,
          sunset_180d: segSunset,
          counts,
        },
        templates: bag,
        flows: { first_purchase: fp, replenishment: rp, sunset: ss },
        previewSlugs,
      },
    };
  }

  const { rows: matchaAfter } = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM email_flow WHERE store_id LIKE $1 AND deleted_at IS NULL) flows,
       (SELECT count(*)::int FROM email_template WHERE store_id LIKE $1 AND deleted_at IS NULL) templates,
       (SELECT count(*)::int FROM email_segment WHERE store_id LIKE $1 AND deleted_at IS NULL) segments`,
    [`${MATCHA_PREFIX}%`],
  );

  const { rows: delivery } = await pool.query(
    `SELECT id, name, delivery_enabled FROM ermes_store WHERE id = ANY($1)`,
    [[NZ, AU]],
  );

  const { rows: qa } = await pool.query(
    `
    SELECT CASE WHEN store_id=$1 THEN 'NZ' ELSE 'AU' END m, name,
      (html_content LIKE '%Alphamens_Lab__logo_2%') has_logo,
      (html_content LIKE '%#17263B%') has_navy,
      (html_content LIKE '%#F8F5EF%') has_ivory,
      (html_content LIKE '%#E1C795%') has_gold,
      (html_content LIKE '%OUR PRODUCTS%') has_nav,
      (html_content LIKE '%Feel better. Perform better.%') has_slogan,
      (html_content LIKE '%instagram.com/alphamenslab%') has_instagram,
      (html_content LIKE '%{{unsubscribe_url}}%') has_unsub,
      (html_content LIKE '%Unsubscribe</a>%' AND html_content LIKE '%border:1px solid #17263B%') has_unsub_btn,
      (html_content LIKE '%Non-rural%') has_non_rural,
      (html_content LIKE '%AlphaMens Lab NZ%' OR html_content LIKE '%AlphaMens Lab AU%') has_market_suffix,
      (html_content ~* '(WELCOME10|CART10|BACK20|COMEBACK|%[0-9]{1,2}% off|Use code)') has_discount_copy,
      (html_content LIKE '%Quay Street%' OR html_content LIKE '%Chifley Square%') has_address
    FROM email_template
    WHERE deleted_at IS NULL AND store_id = ANY($2)
      AND name ~ '^(NZ|AU) · (First purchase|Replenishment|Sunset)'
    ORDER BY 1, name`,
    [NZ, [NZ, AU]],
  );

  const { rows: flowQa } = await pool.query(
    `
    SELECT CASE WHEN store_id=$1 THEN 'NZ' ELSE 'AU' END m, name, status::text,
      trigger_event, (steps::text LIKE '%check_event_types_since_start%') has_cond
    FROM email_flow
    WHERE deleted_at IS NULL AND store_id = ANY($2)
      AND name ~ '^(NZ|AU) · (First purchase|Replenishment|Sunset)'
    ORDER BY 1, name`,
    [NZ, [NZ, AU]],
  );

  report.matchaAfter = matchaAfter[0];
  report.matchaUnchanged =
    JSON.stringify(matchaBefore[0]) === JSON.stringify(matchaAfter[0]);
  report.delivery = delivery;
  report.templateQa = qa;
  report.flowQa = flowQa;

  console.log(JSON.stringify(report, null, 2));

  const qaFail = qa.some(
    (r) =>
      !r.has_logo ||
      !r.has_navy ||
      !r.has_ivory ||
      !r.has_gold ||
      !r.has_nav ||
      !r.has_slogan ||
      !r.has_instagram ||
      !r.has_unsub ||
      !r.has_unsub_btn ||
      r.has_non_rural ||
      r.has_market_suffix ||
      r.has_discount_copy ||
      !r.has_address,
  );
  if (qaFail && !dryRun) {
    throw new Error("Template QA failed — see templateQa in report");
  }
  if (!report.matchaUnchanged) {
    throw new Error("Matchá asset counts changed — abort");
  }

  await pool.end?.();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
