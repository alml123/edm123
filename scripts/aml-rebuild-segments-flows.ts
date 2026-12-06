/**
 * AML NZ+AU: soft-delete old segments/flows and rebuild core lifecycle
 * (draft only; does not enable delivery or activate flows).
 */
import { randomBytes } from "node:crypto";
import { getMessagingService } from "../packages/db/src/service.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const MATCHA_GUARD = "store_56"; // prefix guard — never touch

type Market = {
  storeId: string;
  label: "NZ" | "AU";
  brand: string;
  companyName: string;
  copyrightName: string;
  supportEmail: string;
  addressLines: string[];
  slogan: string;
  mapUrl: string;
  navLinks: Array<{ label: string; path: string }>;
  socialLinks: Array<{ label: string; url: string }>;
  domain: string;
  senderName: string;
  senderEmail: string;
  ship: string;
  stock: string;
  currencyNote: string;
  logoUrl: string;
  featuredSet: Array<{
    title: string;
    benefit: string;
    priceLabel: string;
    imageUrl: string;
    path: string;
  }>;
};

const markets: Market[] = [
  {
    storeId: NZ,
    label: "NZ",
    brand: "AlphaMens Lab",
    companyName: "AlphaMens Lab NZ",
    copyrightName: "AlphaMensLab NZ",
    supportEmail: "info@alphamenslab.co.nz",
    addressLines: [
      "Level 26, HSBC Tower",
      "188 Quay Street",
      "Auckland CBD, New Zealand",
    ],
    slogan: "Feel better. Perform better.",
    mapUrl:
      "https://maps.google.com/?q=Level+26,+HSBC+Tower,+188+Quay+Street,+Auckland+CBD,+New+Zealand",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    domain: "https://alphamenslab.co.nz",
    senderName: "AlphaMens Lab NZ",
    senderEmail: "info@alphamenslab.co.nz",
    ship: "Free shipping NZ$99+",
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
          "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/01-magtein-main.webp?v=1795855140",
        path: "/products/magnesium",
      },
    ],
  },
  {
    storeId: AU,
    label: "AU",
    brand: "AlphaMens Lab",
    companyName: "AlphaMens Lab AU",
    copyrightName: "AlphaMens Lab",
    supportEmail: "info@alphamenslab.com.au",
    addressLines: [
      "Level 19, Chifley Tower",
      "2 Chifley Square",
      "NSW 2000 Australia",
    ],
    slogan: "Feel better. Perform better.",
    mapUrl:
      "https://maps.google.com/?q=Level+19,+Chifley+Tower,+2+Chifley+Square,+NSW+2000+Australia",
    navLinks: [
      { label: "OUR PRODUCTS", path: "/collections/all" },
      { label: "DISCOVER", path: "/pages/about" },
      { label: "LEARN", path: "/blogs/news" },
    ],
    socialLinks: AML_SOCIALS,
    domain: "https://alphamenslab.com.au",
    senderName: "AlphaMens Lab AU",
    senderEmail: "info@alphamenslab.com.au",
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
  },
];

type AmlHtmlKind = "welcome" | "cart" | "checkout" | "winback";

function sid(prefix: string) {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

function logoHeader(m: Market) {
  return `<tr><td align="center" style="padding:28px 32px 20px 32px;border-bottom:1px solid #D9D4CD;background:#FFFFFF;">
    <a href="${m.domain}" style="text-decoration:none;">
      <img src="${m.logoUrl}" width="180" alt="${escapeHtml(m.brand)}" style="display:block;width:180px;max-width:70%;height:auto;border:0;margin:0 auto;" />
    </a>
  </td></tr>`;
}

function itemsBlock() {
  // Recovery / commerce payload fields after enrichItems + lineItems mapping.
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

function featuredSetBlock(m: Market) {
  const rows = m.featuredSet
    .map((p, idx) => {
      const url = `${m.domain}${p.path}`;
      const border =
        idx < m.featuredSet.length - 1
          ? "border-bottom:1px solid #D9D4CD;"
          : "";
      return `<tr>
        <td width="88" valign="middle" style="padding:14px 10px 14px 14px;width:88px;${border}">
          <a href="${url}"><img src="${p.imageUrl}" width="64" height="64" alt="${escapeHtml(p.title)}" style="display:block;width:64px;height:64px;object-fit:contain;border:0;background:#FFFFFF;" /></a>
        </td>
        <td valign="middle" style="padding:14px 14px 14px 0;${border}">
          <p style="margin:0 0 4px 0;font-size:15px;line-height:1.35;color:#111111;font-weight:700;">${escapeHtml(p.title)}</p>
          <p style="margin:0 0 4px 0;font-size:12px;line-height:1.45;color:#3A3A3A;">${escapeHtml(p.benefit)}</p>
          <p style="margin:0;font-size:13px;color:#111111;font-weight:700;">${escapeHtml(p.priceLabel)}</p>
        </td>
      </tr>`;
    })
    .join("");
  return `<tr><td style="padding:8px 32px 24px 32px;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #D9D4CD;background:#F7F7F7;">
      <tr><td colspan="2" style="padding:12px 14px 2px 14px;"><div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#A69058;">Popular formulas</div></td></tr>
      ${rows}
    </table>
  </td></tr>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const AML_SOCIALS: Array<{ label: string; url: string }> = [
  { label: "Instagram", url: "https://www.instagram.com/alphamenslab/" },
  {
    label: "Facebook",
    url: "https://www.facebook.com/profile.php?id=61559989541522",
  },
];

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
    eyebrow?: string;
    headline: string;
    support: string;
    ctaLabel: string;
    ctaPath: string;
    secondary?: string;
    kind: AmlHtmlKind;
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
    ${input.eyebrow ? `<div style="margin:0 0 10px 0;font-size:12px;color:#A69058;font-family:Arial,Helvetica,sans-serif;">${escapeHtml(input.eyebrow)}</div>` : ""}
    <h1 style="margin:0 0 12px 0;font-size:28px;line-height:1.25;color:#111111;font-weight:700;">${escapeHtml(input.headline)}</h1>
    <p style="margin:0 0 20px 0;font-size:16px;line-height:1.5;color:#3A3A3A;">${escapeHtml(input.support)}</p>
  </td></tr>
  ${showItems ? itemsBlock() : ""}
  ${showFeatured ? featuredSetBlock(m) : ""}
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
    name: "Has placed order? (commerce or last_order_at)",
    check_event_types_since_start: ["order.placed"],
    exclude_trigger_order: true,
    true_branch: [],
    false_branch: falseBranch,
  };
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL required");
  const service = getMessagingService();

  // 1) Soft-delete old NZ/AU segments + flows only
  const oldSegs = await service.listEmailSegments();
  const oldFlows = await service.listEmailFlows();
  const segIds = oldSegs
    .filter(
      (s) =>
        (s.store_id === NZ || s.store_id === AU) &&
        !String(s.store_id).startsWith(MATCHA_GUARD),
    )
    .map((s) => String(s.id));
  const flowIds = oldFlows
    .filter(
      (f) =>
        (f.store_id === NZ || f.store_id === AU) &&
        !String(f.store_id).startsWith(MATCHA_GUARD),
    )
    .map((f) => String(f.id));

  console.log(
    JSON.stringify({
      delete_segments: segIds.length,
      delete_flows: flowIds.length,
    }),
  );
  if (segIds.length) await service.deleteEmailSegments(segIds);
  if (flowIds.length) await service.deleteEmailFlows(flowIds);

  // Guard: Matchá still has live flows
  const afterFlows = await service.listEmailFlows({
    store_id: undefined as never,
  });
  const matchaLeft = (await service.listEmailFlows()).filter(
    (f) => f.store_id !== NZ && f.store_id !== AU && !f.deleted_at,
  );
  console.log("non_aml_flows_remaining", matchaLeft.length, afterFlows.length);

  const created: Record<string, unknown> = { NZ: {}, AU: {} };

  for (const m of markets) {
    const bag: Record<string, string> = {};

    // --- Templates ---
    const tplSpecs = [
      {
        key: "welcome1",
        name: `${m.label} · Welcome #1`,
        subject: "Welcome to AlphaMens Lab",
        preview: "Feel better. Perform better.",
        headline: "Feel better. Perform better.",
        support:
          "Thanks for joining AlphaMens Lab. Explore science-led formulas for energy, focus and recovery — built for simple daily routines.",
        cta: "EXPLORE BEST SELLERS",
        path: "/collections/all",
        kind: "welcome" as const,
        secondary:
          "Start with one clear routine. Premium formulas. Clear labels. No fluff.",
      },
      {
        key: "welcome2",
        name: `${m.label} · Welcome #2`,
        subject: "Simple routines. Premium formulas.",
        preview: "A calm next step for your stack.",
        headline: "Simple routines. Premium formulas.",
        support:
          "Not sure where to begin? Our best sellers are a clean place to start — one benefit line, clear purchase options, and trust cues you already see on the site.",
        cta: "VIEW BEST SELLERS",
        path: "/collections/all",
        kind: "welcome" as const,
      },
      {
        key: "cart1",
        name: `${m.label} · Abandoned cart #1`,
        subject: "Your {{itemStackLabel items}} stack is saved",
        preview: "Science-led formulas. Ready when you are.",
        headline: "Your {{itemStackLabel items}} stack is saved",
        support:
          "These science-led formulas are still in your bag — clear labels for everyday routines. Continue when you’re ready.",
        cta: "CONTINUE TO CART",
        path: "/cart",
        kind: "cart" as const,
      },
      {
        key: "cart2",
        name: `${m.label} · Abandoned cart #2`,
        subject: "Still thinking about {{itemStackLabel items}}?",
        preview: `${m.ship}.`,
        headline: "{{itemStackLabel items}} — ready when you are",
        support: `Complete your order with confidence. ${m.ship}. ${m.stock}.`,
        cta: "COMPLETE CHECKOUT",
        path: "/cart",
        kind: "cart" as const,
      },
      {
        key: "checkout1",
        name: `${m.label} · Abandoned checkout #1`,
        subject: "Your {{itemStackLabel items}} checkout is open",
        preview: "One step left.",
        headline: "Your {{itemStackLabel items}} checkout is open",
        support:
          "Your checkout is still open. Complete it to lock in your routine essentials.",
        cta: "COMPLETE ORDER",
        path: "/checkout",
        kind: "checkout" as const,
      },
      {
        key: "checkout2",
        name: `${m.label} · Abandoned checkout #2`,
        subject: "Finish your {{itemStackLabel items}} order",
        preview: m.ship,
        headline: "Finish your {{itemStackLabel items}} order",
        support: `We saved your progress. ${m.ship}. Premium science-led formulas, ready to ship.`,
        cta: "RETURN TO CHECKOUT",
        path: "/checkout",
        kind: "checkout" as const,
      },
      {
        key: "wb1",
        name: `${m.label} · Win-back #1`,
        subject: "Your routine is ready when you are",
        preview: "Daily support for focus and recovery.",
        headline: "Daily support for better focus and recovery",
        support:
          "It’s been a while. Whenever you’re ready, the same clean, science-led formulas are here for your routine.",
        cta: "SHOP NOW",
        path: "/collections/all",
        kind: "winback" as const,
      },
      {
        key: "wb2",
        name: `${m.label} · Win-back #2`,
        subject: "A calm nudge back to your stack",
        preview: "Best sellers, clear labels.",
        headline: "Come back to what works",
        support:
          "Revisit best sellers with clear labels and straightforward benefits — no noise, just the routine.",
        cta: "EXPLORE BEST SELLERS",
        path: "/collections/all",
        kind: "winback" as const,
      },
    ] as const;

    for (const spec of tplSpecs) {
      const [tpl] = await service.createEmailTemplates([
        {
          store_id: m.storeId,
          name: spec.name,
          subject: spec.subject,
          preview_text: spec.preview,
          category: "lifecycle",
          is_active: true,
          html_content: amlEmailHtml(m, {
            headline: spec.headline,
            support: spec.support,
            ctaLabel: spec.cta,
            ctaPath: spec.path,
            secondary:
              "secondary" in spec
                ? (spec as { secondary?: string }).secondary
                : undefined,
            kind: spec.kind,
          }),
          text_content: `${spec.headline}\n\n${spec.support}\n\n${spec.cta}: ${m.domain}${spec.path}\n\n${m.ship}\n${m.domain}`,
          _publish: true,
        },
      ]);
      bag[spec.key] = String(tpl.id);
    }

    // --- Segments (native rules, not klaviyo tags) ---
    const segDefs = [
      {
        key: "all_sub",
        name: `${m.label} · All subscribed`,
        description: "Subscribed profiles for this store",
        rules: {
          match: "all",
          conditions: [
            { field: "subscribed", operator: "equals", value: true },
          ],
        },
      },
      {
        key: "buyers",
        name: `${m.label} · Buyers (subscribed)`,
        description: "Subscribed with order_count > 0 (native)",
        rules: {
          match: "all",
          conditions: [
            { field: "subscribed", operator: "equals", value: true },
            {
              field: "properties.order_count",
              operator: "greater_than",
              value: 0,
            },
          ],
        },
      },
      {
        key: "buyers_90",
        name: `${m.label} · Buyers · ordered in last 90 days`,
        description: "Native last_order_at within 90 days + order_count > 0",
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
              operator: "within_days",
              value: 90,
            },
          ],
        },
      },
      {
        key: "lapsed_90",
        name: `${m.label} · Buyers · lapsed 90d+`,
        description:
          "Campaign audience for win-back; last_order older than 90d",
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
              value: 90,
            },
          ],
        },
      },
      {
        key: "non_buyers",
        name: `${m.label} · Non-buyers (subscribed)`,
        description: "Subscribed with order_count = 0",
        rules: {
          match: "all",
          conditions: [
            { field: "subscribed", operator: "equals", value: true },
            {
              field: "properties.order_count",
              operator: "equals",
              value: 0,
            },
          ],
        },
      },
    ] as const;

    for (const seg of segDefs) {
      const [row] = await service.createEmailSegments([
        {
          store_id: m.storeId,
          name: seg.name,
          description: seg.description,
          status: "active",
          rules: seg.rules,
        },
      ]);
      bag[seg.key] = String(row.id);
    }

    // --- Flows (all draft) ---
    const welcomeSteps = [
      emailStep({
        stepId: "email_welcome_1",
        name: "Welcome #1",
        templateId: bag.welcome1,
        subject: "Welcome to AlphaMens Lab",
        preview: "Feel better. Perform better.",
        market: m,
        skip: ["order.placed"],
      }),
      delay("delay_welcome_2", 2, "days"),
      orderedCondition("cond_welcome_ordered", [
        emailStep({
          stepId: "email_welcome_2",
          name: "Welcome #2",
          templateId: bag.welcome2,
          subject: "Simple routines. Premium formulas.",
          preview: "A calm next step for your stack.",
          market: m,
          skip: ["order.placed"],
        }),
      ]),
    ];

    const cartSteps = [
      emailStep({
        stepId: "email_cart_1",
        name: "Cart #1",
        templateId: bag.cart1,
        subject: "Your cart is saved",
        preview: "Pick up where you left off.",
        market: m,
        skip: ["order.placed", "checkout.abandoned"],
      }),
      delay("delay_cart_2", 24, "hours"),
      orderedCondition("cond_cart_ordered", [
        emailStep({
          stepId: "email_cart_2",
          name: "Cart #2",
          templateId: bag.cart2,
          subject: "Still thinking it over?",
          preview: m.ship,
          market: m,
          skip: ["order.placed", "checkout.abandoned"],
        }),
      ]),
    ];

    const checkoutSteps = [
      emailStep({
        stepId: "email_checkout_1",
        name: "Checkout #1",
        templateId: bag.checkout1,
        subject: "Your checkout is almost done",
        preview: "One step left.",
        market: m,
        skip: ["order.placed"],
      }),
      delay("delay_checkout_2", 24, "hours"),
      orderedCondition("cond_checkout_ordered", [
        emailStep({
          stepId: "email_checkout_2",
          name: "Checkout #2",
          templateId: bag.checkout2,
          subject: "Finish your AlphaMens Lab order",
          preview: m.ship,
          market: m,
          skip: ["order.placed"],
        }),
      ]),
    ];

    const winbackSteps = [
      emailStep({
        stepId: "email_wb_1",
        name: "Win-back #1",
        templateId: bag.wb1,
        subject: "Your routine is ready when you are",
        preview: "Daily support for focus and recovery.",
        market: m,
        skip: ["order.placed"],
      }),
      delay("delay_wb_2", 7, "days"),
      orderedCondition("cond_wb_ordered", [
        emailStep({
          stepId: "email_wb_2",
          name: "Win-back #2",
          templateId: bag.wb2,
          subject: "A calm nudge back to your stack",
          preview: "Best sellers, clear labels.",
          market: m,
          skip: ["order.placed"],
        }),
      ]),
    ];

    const flowDefs = [
      {
        key: "welcome",
        name: `${m.label} · Welcome · new subscribers`,
        trigger: "newsletter.subscribed",
        steps: welcomeSteps,
        reentry_mode: "never",
        trigger_delay_hours: 0,
        tags: ["aml", "lifecycle", "welcome"],
      },
      {
        key: "cart",
        name: `${m.label} · Abandoned cart · recover`,
        trigger: "cart.abandoned",
        steps: cartSteps,
        reentry_mode: "after_duration",
        reentry_duration: 7,
        reentry_unit: "days",
        trigger_delay_hours: 1,
        tags: ["aml", "lifecycle", "abandon", "cart"],
      },
      {
        key: "checkout",
        name: `${m.label} · Abandoned checkout · recover`,
        trigger: "checkout.abandoned",
        steps: checkoutSteps,
        reentry_mode: "after_duration",
        reentry_duration: 7,
        reentry_unit: "days",
        trigger_delay_hours: 1,
        tags: ["aml", "lifecycle", "abandon", "checkout"],
      },
      {
        key: "winback",
        name: `${m.label} · Win-back · inactive buyers (90d+)`,
        trigger: "customer.inactive",
        steps: winbackSteps,
        reentry_mode: "after_duration",
        reentry_duration: 90,
        reentry_unit: "days",
        trigger_delay_hours: 0,
        tags: ["aml", "lifecycle", "winback"],
      },
    ] as const;

    for (const f of flowDefs) {
      const [row] = await service.createEmailFlows([
        {
          store_id: m.storeId,
          name: f.name,
          description: `AML lifecycle · ${f.key} · draft · style-guide light system`,
          status: "draft",
          message_kind: "marketing",
          trigger_event: f.trigger,
          trigger_conditions: [],
          trigger_delay_hours: f.trigger_delay_hours,
          reentry_mode: f.reentry_mode,
          reentry_duration: "reentry_duration" in f ? f.reentry_duration : null,
          reentry_unit: "reentry_unit" in f ? f.reentry_unit : null,
          steps: f.steps,
          tags: f.tags,
        },
      ]);
      bag[f.key] = String(row.id);
    }

    created[m.label] = bag;
    console.log("market_done", m.label, bag);
  }

  // Verify delivery still off + Matchá untouched active count
  const { getPool } = await import("../packages/db/src/client.ts");
  const pool = getPool();
  const delivery = await pool.query(
    `SELECT id, name, delivery_enabled FROM ermes_store WHERE id = ANY($1)`,
    [markets.map((m) => m.storeId)],
  );
  const counts = await pool.query(
    `
    SELECT 'seg' AS t, store_id, count(*) FILTER (WHERE deleted_at IS NULL) AS live,
           count(*) FILTER (WHERE deleted_at IS NOT NULL) AS deleted
    FROM email_segment
    WHERE store_id = ANY($1)
    GROUP BY store_id
    UNION ALL
    SELECT 'flow', store_id, count(*) FILTER (WHERE deleted_at IS NULL),
           count(*) FILTER (WHERE deleted_at IS NOT NULL)
    FROM email_flow
    WHERE store_id = ANY($1)
    GROUP BY store_id
    ORDER BY 1,2
  `,
    [markets.map((m) => m.storeId)],
  );
  const matchaActive = await pool.query(`
    SELECT count(*)::int AS n FROM email_flow
    WHERE deleted_at IS NULL AND status = 'active'
      AND store_id NOT IN ('store_legacy_primary','store_9ed8cf180f344320b8366d1f5a4dfb46')
  `);
  const skipCheck = await pool.query(
    `
    SELECT store_id, name,
      (steps::text LIKE '%skip_if_event_types_since_start%') AS has_skip,
      (steps::text LIKE '%check_event_types_since_start%') AS has_cond,
      status::text
    FROM email_flow
    WHERE deleted_at IS NULL
      AND store_id = ANY($1)
    ORDER BY store_id, name
  `,
    [markets.map((m) => m.storeId)],
  );

  console.log(
    JSON.stringify(
      {
        created,
        delivery: delivery.rows,
        counts: counts.rows,
        matcha_active_flows: matchaActive.rows[0]?.n,
        skip_check: skipCheck.rows,
      },
      null,
      2,
    ),
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
