// AlphaMens Lab — VIP abandoned-checkout recovery emails (3 steps), same "editorial" v2 system.
// Pure builder: amlVipCheckout(market) -> [{ key, name, subject, preview_text, html, text_content, category }].
// Used from the Ermes admin (browser) to create NEW draft templates. Never edits existing ones.
// Helpers below are copied verbatim from scripts/aml-flow-v2-builder.cjs so both builders render identically.
function amlVipCheckout(m) {
  const IMG = "https://cdn.shopify.com/s/files/1/0740/1986/4887/files/";
  const img = (f, w, h) =>
    `${IMG}${f}?width=${w || 1200}${h ? `&height=${h}&crop=center` : ""}&format=pjpg&quality=80`;
  const LOGO = IMG + "Alphamens_Lab__logo_2.pdf.webp?width=360&format=png";
  const D = m.domain;
  const C = {
    page: "#EDE6DE",
    card: "#F7F3EE",
    ink: "#141413",
    muted: "#6B655D",
    line: "#DDD4C8",
    tile: "#FFFFFF",
    sand: "#E4DACD",
  };
  const F = "'Inter','Helvetica Neue',Helvetica,Arial,sans-serif";
  const esc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const pad = (html, p, extra) =>
    `<tr><td class="px" style="padding:${p || "0 48px"};${extra || ""}">${html}</td></tr>`;
  const eyebrow = (t) =>
    `<div style="font-family:${F};font-size:11px;line-height:16px;letter-spacing:0.22em;text-transform:uppercase;color:${C.muted};font-weight:500;margin:0 0 16px 0;">${t}</div>`;
  const h1 = (t) =>
    `<h1 class="h1" style="margin:0 0 18px 0;font-family:${F};font-size:38px;line-height:42px;letter-spacing:-0.025em;font-weight:500;color:${C.ink};">${t}</h1>`;
  const h2 = (t) =>
    `<h2 style="margin:0 0 10px 0;font-family:${F};font-size:22px;line-height:28px;letter-spacing:-0.015em;font-weight:500;color:${C.ink};">${t}</h2>`;
  const p = (t, mb) =>
    `<p style="margin:0 0 ${mb == null ? 16 : mb}px 0;font-family:${F};font-size:16px;line-height:26px;color:${C.ink};">${t}</p>`;
  const small = (t, mb) =>
    `<p style="margin:0 0 ${mb == null ? 0 : mb}px 0;font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">${t}</p>`;
  const btn = (label, href) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td align="center" bgcolor="${C.ink}" style="border-radius:999px;background:${C.ink};"><a href="${href}" style="display:inline-block;padding:17px 34px;font-family:${F};font-size:12px;line-height:14px;letter-spacing:0.16em;text-transform:uppercase;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px;">${label}&nbsp;&nbsp;&rarr;</a></td></tr></table>`;
  const link = (label, href) =>
    `<a href="${href}" style="font-family:${F};font-size:13px;letter-spacing:0.04em;color:${C.ink};text-decoration:underline;text-underline-offset:3px;">${label}</a>`;
  const rule = (m2) =>
    `<tr><td class="px" style="padding:${m2 || "40px 48px"};"><div style="height:1px;line-height:1px;font-size:0;background:${C.line};">&nbsp;</div></td></tr>`;
  const space = (h) =>
    `<tr><td style="height:${h}px;line-height:${h}px;font-size:0;">&nbsp;</td></tr>`;
  const hero = (file, alt, href, cropH, cropMode) =>
    `<tr><td style="padding:0;"><a href="${href || D}" style="text-decoration:none;"><img src="${cropH ? `${IMG}${file}?width=1200&height=${cropH}&crop=${cropMode || "top"}&format=pjpg&quality=80` : img(file, 1200)}" width="600" alt="${esc(alt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></a></td></tr>`;

  // Order / cart items (Handlebars, same context keys as the v1 templates).
  const items = (fallbackHref) => `<tr><td class="px" style="padding:0 48px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid ${C.line};">
{{#each items}}
<tr>
<td width="96" valign="middle" style="padding:18px 0;border-bottom:1px solid ${C.line};width:96px;">
{{#if thumbnail}}<a href="{{#if product_url}}{{product_url}}{{else}}${fallbackHref}{{/if}}" style="text-decoration:none;"><img src="{{thumbnail}}" width="80" height="80" alt="{{#if image_alt}}{{image_alt}}{{else}}{{title}}{{/if}}" style="display:block;width:80px;height:80px;object-fit:contain;background:${C.tile};border:0;"></a>{{/if}}
</td>
<td valign="middle" style="padding:18px 12px 18px 16px;border-bottom:1px solid ${C.line};font-family:${F};">
<p style="margin:0 0 4px 0;font-size:15px;line-height:21px;font-weight:500;color:${C.ink};">{{title}}</p>
<p style="margin:0;font-size:13px;line-height:19px;color:${C.muted};">{{#if variant_title}}{{variant_title}} &middot; {{/if}}Qty {{quantity}}</p>
</td>
<td valign="middle" align="right" style="padding:18px 0;border-bottom:1px solid ${C.line};font-family:${F};font-size:15px;line-height:21px;color:${C.ink};white-space:nowrap;">{{formatCurrency line_price ../currency}}</td>
</tr>
{{/each}}
</table></td></tr>`;

  // Live storefront collections (same recommended_collections context as v1).
  const collections = (title) => `{{#if recommended_collections}}
${rule("48px 48px 40px 48px")}
${pad(eyebrow(title))}
{{#each recommended_collections}}
<tr><td class="px" style="padding:0 48px 36px 48px;">
${h2("{{title}}")}
<p style="margin:0 0 14px 0;font-family:${F};font-size:14px;line-height:22px;color:${C.muted};">{{why}}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid ${C.line};">
{{#each products}}
<tr>
<td width="76" valign="middle" style="padding:14px 0;border-bottom:1px solid ${C.line};width:76px;"><a href="{{url}}" style="text-decoration:none;"><img src="{{image}}" width="60" height="60" alt="{{title}}" style="display:block;width:60px;height:60px;object-fit:contain;background:${C.tile};border:0;"></a></td>
<td valign="middle" style="padding:14px 12px;border-bottom:1px solid ${C.line};font-family:${F};"><a href="{{url}}" style="font-size:14px;line-height:20px;font-weight:500;color:${C.ink};text-decoration:none;">{{title}}</a><br><span style="font-size:13px;line-height:19px;color:${C.muted};">{{priceLabel}}</span></td>
<td valign="middle" align="right" style="padding:14px 0;border-bottom:1px solid ${C.line};font-family:${F};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;"><a href="{{url}}" style="color:${C.ink};text-decoration:none;">Shop&nbsp;&rarr;</a></td>
</tr>
{{/each}}
</table>
<p style="margin:14px 0 0 0;">${link("Explore {{title}}", "{{url}}")}</p>
</td></tr>
{{/each}}
{{/if}}`;

  const code = (
    codeTxt,
    label,
    detail,
  ) => `<tr><td class="px" style="padding:8px 48px 0 48px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:${C.sand};">
<tr><td align="center" style="padding:30px 24px 28px 24px;font-family:${F};text-align:center;">
<div style="font-size:11px;line-height:16px;letter-spacing:0.22em;text-transform:uppercase;color:${C.muted};margin:0 0 10px 0;">${label}</div>
<div style="font-size:28px;line-height:34px;letter-spacing:0.14em;font-weight:500;color:${C.ink};margin:0 0 8px 0;">${codeTxt}</div>
<div style="font-size:12px;line-height:18px;color:${C.muted};">${detail}</div>
</td></tr></table></td></tr>`;

  const pillars = () => {
    const cell = (t, s) =>
      `<td width="50%" valign="top" style="padding:18px 12px 18px 0;border-top:1px solid ${C.line};font-family:${F};"><p style="margin:0 0 4px 0;font-size:14px;line-height:20px;font-weight:500;color:${C.ink};">${t}</p><p style="margin:0;font-size:13px;line-height:19px;color:${C.muted};">${s}</p></td>`;
    return `<tr><td class="px" style="padding:0 48px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
<tr>${cell("Science-led formulas", "Research-backed ingredients at clear, transparent doses.")}${cell("Independently tested", "Every product checked by accredited third-party labs.")}</tr>
<tr>${cell("45-day money-back guarantee", "Try it properly. If it is not for you, we will make it right.")}${cell(`Free shipping over ${m.ship}`, `Fast delivery across ${m.country}.`)}</tr>
</table></td></tr>`;
  };

  const trustLine = () =>
    `<tr><td class="px" style="padding:28px 48px 0 48px;font-family:${F};font-size:12px;line-height:18px;letter-spacing:0.04em;color:${C.muted};">&#9733;&#9733;&#9733;&#9733;&#9733;&nbsp; 4.9/5 from 10,000+ customers &nbsp;&middot;&nbsp; 45-day money-back guarantee &nbsp;&middot;&nbsp; Free shipping over ${m.ship}</td></tr>`;

  const goals = () => {
    const g = [
      ["Men&rsquo;s Vitality", "mens-vitality", "mens_vitality.jpg"],
      ["Longevity &amp; Wellness", "longevity-wellness", "longevity.jpg"],
      [
        "Performance &amp; Muscle",
        "performance-muscle",
        "1785785378_0_33c15046-b279-4ab7-a509-5fe39923cae0.webp",
      ],
      ["Metabolic Health", "metabolic-health", "metabolic.webp"],
      ["Shop for Men", "shop-for-men", "about_-1.webp"],
      ["Shop for Women", "shop-for-women", "glutathione.jpg"],
    ];
    const cell = ([t, h, f]) =>
      `<td class="g" width="50%" valign="top" style="padding:0 6px 22px 6px;"><a href="${D}/collections/${h}" style="text-decoration:none;color:${C.ink};"><img src="${img(f, 460, 575)}" width="246" alt="" style="display:block;width:100%;max-width:246px;height:auto;border:0;margin:0 0 12px 0;"><span style="font-family:${F};font-size:14px;line-height:20px;font-weight:500;color:${C.ink};">${t}&nbsp;&rarr;</span></a></td>`;
    let rows = "";
    for (let i = 0; i < g.length; i += 2)
      rows += `<tr>${cell(g[i])}${cell(g[i + 1])}</tr>`;
    return `<tr><td class="px" style="padding:0 42px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows}</table></td></tr>`;
  };

  const shell = (preview, title, body) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
a{color:${C.ink};}
@media only screen and (max-width:620px){
 .wrap{width:100%!important;}
 .px{padding-left:24px!important;padding-right:24px!important;}
 .h1{font-size:31px!important;line-height:36px!important;}
 .g{display:block!important;width:100%!important;padding:0 6px 22px 6px!important;}
 .g img{max-width:100%!important;}
}
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${esc(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};border-collapse:collapse;">
<tr><td align="center" style="padding:24px 0 40px 0;">
<table class="wrap" role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${C.card};border-collapse:collapse;">
<tr><td align="center" style="padding:30px 48px 26px 48px;"><a href="${D}" style="text-decoration:none;"><img src="${LOGO}" width="150" alt="AlphaMens Lab" style="display:block;width:150px;height:auto;border:0;margin:0 auto;"></a></td></tr>
<tr><td align="center" style="padding:0 0 22px 0;font-family:${F};font-size:11px;letter-spacing:0.2em;text-transform:uppercase;">
<a href="${D}/collections/all" style="color:${C.ink};text-decoration:none;">Shop</a>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<a href="${D}/collections/shop-for-men" style="color:${C.ink};text-decoration:none;">Men</a>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<a href="${D}/collections/shop-for-women" style="color:${C.ink};text-decoration:none;">Women</a>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<a href="${D}/blogs/news" style="color:${C.ink};text-decoration:none;">Learn</a>
</td></tr>
${body}
${space(48)}
<tr><td class="px" style="padding:40px 48px 36px 48px;background:${C.ink};font-family:${F};text-align:center;" align="center">
<p style="margin:0 0 6px 0;font-size:20px;line-height:26px;letter-spacing:-0.01em;font-weight:500;color:#FFFFFF;">Feel better. Perform better.</p>
<p style="margin:0 0 22px 0;font-size:12px;line-height:18px;letter-spacing:0.18em;text-transform:uppercase;color:#A8A29A;">Science-led wellness for men &amp; women</p>
<p style="margin:0 0 22px 0;font-size:12px;line-height:18px;letter-spacing:0.14em;text-transform:uppercase;">
<a href="https://www.instagram.com/alphamenslab/" style="color:#FFFFFF;text-decoration:none;">Instagram</a>&nbsp;&nbsp;&nbsp;&middot;&nbsp;&nbsp;&nbsp;<a href="https://www.facebook.com/profile.php?id=61559989541522" style="color:#FFFFFF;text-decoration:none;">Facebook</a>&nbsp;&nbsp;&nbsp;&middot;&nbsp;&nbsp;&nbsp;<a href="${D}" style="color:#FFFFFF;text-decoration:none;">${m.host}</a></p>
<p style="margin:0 0 8px 0;font-size:12px;line-height:18px;color:#A8A29A;">AlphaMens Lab &middot; ${m.address}</p>
<p style="margin:0;font-size:12px;line-height:18px;color:#A8A29A;">You are receiving this because you subscribed or shopped with us. <a href="{{{unsubscribe_url}}}" style="color:#FFFFFF;text-decoration:underline;">Unsubscribe</a></p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const intro = (eb, title, copy) =>
    pad(eyebrow(eb) + h1(title) + copy, "20px 48px 8px 48px");
  const cta = (label, href, after) =>
    `<tr><td class="px" style="padding:20px 48px 0 48px;">${btn(label, href)}${after ? `<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>${after}` : ""}</td></tr>`;
  const firstItem = `{{#if items.[0].product_url}}{{items.[0].product_url}}{{else}}${D}/collections/all{{/if}}`;
  const cartHref = `{{#if checkout_url}}{{checkout_url}}{{else}}${D}/cart{{/if}}`;
  const checkoutHref = `{{#if checkout_url}}{{checkout_url}}{{else}}${D}/checkout{{/if}}`;

  const E = [];
  const add = (key, nameSuffix, subject, preview, body, textLines) =>
    E.push({
      key,
      name: `【草稿·待确认】${m.label} · ${nameSuffix} · VIP`,
      category: "lifecycle",
      subject,
      preview_text: preview,
      html: shell(preview, subject, body),
      text_content: [
        ...textLines,
        "",
        "Feel better. Perform better.",
        `AlphaMens Lab · ${m.address}`,
        "Unsubscribe: {{{unsubscribe_url}}}",
      ].join("\n"),
    });
  const hi = "{{#if first_name}}{{first_name}}{{else}}there{{/if}}";
  const itemList =
    "{{#each items}}{{#if @last}}{{#unless @first}} and {{/unless}}{{else}}{{#unless @first}}, {{/unless}}{{/if}}{{title}}{{/each}}";
  const giftHref = `${D}/discount/${m.giftCode}?redirect=/products/${m.giftHandle}`;

  // 1. Reserved (1h after abandonment). Recognition, no offer.
  add(
    "vip_checkout_1",
    "VIP checkout #1",
    "We have kept your order aside",
    "Everything is exactly as you left it.",
    intro(
      "Reserved for you",
      "Set aside, just as you left it.",
      p(`Hi ${hi},`) +
        p(
          "Thank you for being with us as long as you have. Your order is saved exactly as you left it, ready whenever you are.",
          24,
        ),
    ) +
      items(checkoutHref) +
      cta("Complete my order", checkoutHref) +
      pad(
        small(
          "A question about your order or your routine? Simply reply to this email and our team will answer personally.",
        ),
        "22px 48px 0 48px",
      ) +
      space(36) +
      pillars(),
    [
      `Hi ${hi},`,
      "Thank you for being with us as long as you have. Your order is saved exactly as you left it.",
      `Complete my order: ${checkoutHref}`,
      "A question? Simply reply to this email.",
    ],
  );

  // 2. Founder letter (24h). Letter-style, no hero, no product grid.
  const letter = (t, mb) =>
    `<p style="margin:0 0 ${mb == null ? 18 : mb}px 0;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:28px;color:${C.ink};">${t}</p>`;
  add(
    "vip_checkout_2",
    "VIP checkout #2 (founder note)",
    "A note from Joseph",
    "If anything held you back, just reply.",
    pad(
      letter(`Hi ${hi},`) +
        letter(
          `I am Joseph, the founder of AlphaMens Lab. I noticed your order for ${itemList} was left unfinished, and as you have been with us for a while, I wanted to write to you myself.`,
        ) +
        letter(
          "If something held you back, whether it is a question about dosing, how to combine Tongkat Ali with Fadogia, when to cycle, or simply timing, reply to this email. It comes straight to our team, and every reply is answered personally.",
        ) +
        letter(
          `Your order is still saved <a href="${checkoutHref}" style="color:${C.ink};text-decoration:underline;text-underline-offset:3px;">here</a>, whenever you are ready.`,
        ) +
        letter("Thank you for your continued trust.", 28) +
        letter("Joseph Manus", 2) +
        `<p style="margin:0;font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">Founder, AlphaMens Lab</p>`,
      "28px 48px 8px 48px",
    ),
    [
      `Hi ${hi},`,
      "",
      `I am Joseph, the founder of AlphaMens Lab. I noticed your order for ${itemList} was left unfinished, and as you have been with us for a while, I wanted to write to you myself.`,
      "",
      "If something held you back, whether it is a question about dosing, how to combine Tongkat Ali with Fadogia, when to cycle, or simply timing, reply to this email. It comes straight to our team, and every reply is answered personally.",
      "",
      `Your order is still saved here: ${checkoutHref}`,
      "",
      "Thank you for your continued trust.",
      "",
      "Joseph Manus",
      "Founder, AlphaMens Lab",
    ],
  );

  // 3. Gift (72h, only if still no order). Complimentary bottle, never a % discount.
  add(
    "vip_checkout_3",
    "VIP checkout #3 (gift)",
    "Something extra, on us",
    `A complimentary bottle of ${m.giftName} with your order.`,
    intro(
      "With our thanks",
      "A little something extra.",
      p(
        `As a thank you for your loyalty, your next order comes with a complimentary bottle of ${m.giftName} (${m.giftValue} value).`,
      ) +
        p(
          `Tap below, add the bottle to your bag, and the code is applied for you at checkout.`,
          8,
        ),
    ) +
      code(
        m.giftCode,
        "Your gift code",
        `1 complimentary ${m.giftName} with any order &middot; One per customer`,
      ) +
      cta(
        "Add my gift",
        giftHref,
        `<p style="margin:0;font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">Or ${link("return to your saved order", checkoutHref)}.</p>`,
      ) +
      rule("44px 48px 28px 48px") +
      pad(eyebrow("Your saved order")) +
      items(checkoutHref) +
      trustLine(),
    [
      "A little something extra.",
      `As a thank you for your loyalty, your next order comes with a complimentary bottle of ${m.giftName} (${m.giftValue} value).`,
      `Code ${m.giftCode}: 1 complimentary ${m.giftName} with any order, one per customer.`,
      `Add my gift: ${giftHref}`,
      `Return to your saved order: ${checkoutHref}`,
    ],
  );

  return E;
}
const AML_VIP_MARKETS = {
  NZ: {
    label: "NZ",
    domain: "https://alphamenslab.co.nz",
    host: "alphamenslab.co.nz",
    ship: "NZ$99",
    country: "New Zealand",
    address: "Level 26, HSBC Tower, 188 Quay Street, Auckland CBD, New Zealand",
    giftCode: "VIPGIFT-NZ-K4M",
    giftName: "Creatine Monohydrate",
    giftHandle: "creatine",
    giftValue: "NZ$24.95",
  },
  AU: {
    label: "AU",
    domain: "https://alphamenslab.com.au",
    host: "alphamenslab.com.au",
    ship: "A$99",
    country: "Australia",
    address: "Level 19, Chifley Tower, 2 Chifley Square, NSW 2000 Australia",
    giftCode: "VIPGIFT-AU-R7Q",
    giftName: "KSM-66 Ashwagandha",
    giftHandle: "ashwagandha",
    giftValue: "A$34.95",
  },
};
if (typeof module !== "undefined")
  module.exports = { amlVipCheckout, AML_VIP_MARKETS };
