// AlphaMens Lab growth flows: browse abandonment, cross-sell (complete the stack), VIP thank-you.
// Same "editorial" v2 design system as scripts/aml-flow-v2-builder.cjs (stone page, Inter,
// black pill CTA, plinth product photography). Trust claims only as already on the site.
// Pure builder: amlGrowthFlows(market) -> [{ key, name, subject, preview_text, html, text_content, category }].
// Used from the Ermes admin (browser) to create NEW draft templates. Never edits existing ones.
function amlGrowthFlows(m) {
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
      name: `【草稿·待确认】${m.label} · ${nameSuffix} · v2`,
      category: "flow",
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

  // Product spotlight: large product image on a white plinth, name, line, CTA.
  const spotlight = (
    imgUrl,
    alt,
    href,
    name,
    line,
  ) => `<tr><td class="px" style="padding:0 48px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:${C.tile};">
<tr><td align="center" style="padding:0;"><a href="${href}" style="text-decoration:none;"><img src="${imgUrl}" width="504" alt="${alt}" style="display:block;width:100%;max-width:504px;height:auto;border:0;margin:0 auto;"></a></td></tr>
<tr><td align="center" style="padding:24px 32px 28px 32px;font-family:${F};text-align:center;">
<p style="margin:0 0 6px 0;font-size:20px;line-height:26px;letter-spacing:-0.01em;font-weight:500;color:${C.ink};">${name}</p>
<p style="margin:0;font-size:14px;line-height:22px;color:${C.muted};">${line}</p>
</td></tr></table></td></tr>`;

  // ── Browse abandonment ────────────────────────────────────────────────
  // Context from product.viewed: product_title, product_url, product_image_url.
  const viewedHref = `{{#if product_url}}{{product_url}}{{else}}${D}/collections/all{{/if}}`;
  const viewedImg = `{{#if product_image_url}}<tr><td class="px" style="padding:0 48px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;background:${C.tile};"><tr><td align="center" style="padding:0;"><a href="${viewedHref}" style="text-decoration:none;"><img src="{{product_image_url}}" width="504" alt="{{product_title}}" style="display:block;width:100%;max-width:504px;height:auto;border:0;margin:0 auto;"></a></td></tr></table></td></tr>{{/if}}`;
  add(
    "browse_1",
    "Browse abandonment #1",
    "Still considering {{product_title}}?",
    "Everything you need to decide, in one place.",
    intro(
      "Recently viewed",
      "Still considering it?",
      p(
        'You were looking at <strong style="font-weight:600;">{{product_title}}</strong>. Take your time. When you are ready, it is right where you left it.',
        24,
      ),
    ) +
      viewedImg +
      cta("View {{product_title}}", viewedHref) +
      trustLine(),
    [
      "Still considering {{product_title}}?",
      "It is right where you left it.",
      "View: {{product_url}}",
    ],
  );

  add(
    "browse_2",
    "Browse abandonment #2",
    "Why people choose AlphaMens Lab",
    "Science-led. Independently tested. 45 days to decide.",
    intro(
      "Before you decide",
      "Choose with certainty.",
      p(
        "Choosing a supplement should feel certain. Every AlphaMens Lab formula uses research-backed ingredients at clear, transparent doses, is independently tested, and comes with a 45-day money-back guarantee.",
        24,
      ),
    ) +
      viewedImg +
      cta("Take another look", viewedHref) +
      space(40) +
      pillars() +
      collections("You may also like"),
    [
      "Choose with certainty.",
      "Research-backed ingredients. Independently tested. 45-day money-back guarantee.",
      "Take another look: {{product_url}}",
    ],
  );

  // ── Cross-sell (complete the stack) ───────────────────────────────────
  // Pairings use the store's own product copy ("commonly paired with Fadogia",
  // "the methylation partner built for NMN stacks", training/vitality stacks).
  const P = (handle, file, name) => ({
    handle,
    img: `${IMG}${file}?width=1008&format=pjpg&quality=85`,
    name,
    href: `${D}/products/${handle}`,
  });
  const prod = {
    tongkat: P("tongkat", "01-tongkat-main.webp", "Tongkat Ali"),
    fadogia: P(
      "fadogiaagrestis",
      "01-fadogiaagrestis-main_5cb2e173-6a1b-428f-8d52-6e37e016e52a.webp",
      "Fadogia Agrestis",
    ),
    nmn: P("nmn", "01-nmn-main.webp", "NMN"),
    tmg: P("tmg", "01-tmg-main.webp", "TMG (Trimethylglycine)"),
    creatine: P("creatine", "01-creatine-main.webp", "Creatine Monohydrate"),
    inositol: P("inositol", "01-inositol-main.webp", "Inositol"),
    magtein: P(
      "magnesium",
      "01-magtein-main.webp",
      "Magtein&reg; Magnesium L-Threonate",
    ),
  };
  const stack = (
    key,
    nameSuffix,
    subject,
    preview,
    headline,
    copy,
    rec,
    recLine,
    textLines,
  ) =>
    add(
      key,
      nameSuffix,
      subject,
      preview,
      intro("Complete your stack", headline, copy) +
        space(8) +
        spotlight(
          rec.img,
          rec.name.replace(/&reg;/g, ""),
          rec.href,
          rec.name,
          recLine,
        ) +
        cta(
          `Shop ${rec.name}`,
          rec.href,
          small(
            `Free shipping over ${m.ship}. Every order backed by our 45-day money-back guarantee.`,
          ),
        ) +
        rule("44px 48px 28px 48px") +
        pad(eyebrow("Your recent order")) +
        items(`${D}/collections/all`) +
        trustLine(),
      [...textLines, `Shop ${rec.name.replace(/&reg;/g, "")}: ${rec.href}`],
    );

  stack(
    "xs_tongkat",
    "Cross-sell · Tongkat → Fadogia",
    "Tongkat Ali, meet Fadogia",
    "Why the two are so often paired.",
    "Tongkat Ali,<br>meet Fadogia.",
    p(
      "Tongkat Ali is commonly paired with Fadogia Agrestis, a traditional West African botanical used in vitality-focused routines.",
    ) + p("Add it to your next order to complete the stack.", 24),
    prod.fadogia,
    "For vitality-focused stacks.",
    [
      "Tongkat Ali, meet Fadogia.",
      "Tongkat Ali is commonly paired with Fadogia Agrestis in vitality-focused routines.",
    ],
  );

  stack(
    "xs_fadogia",
    "Cross-sell · Fadogia → Tongkat",
    "Fadogia, meet Tongkat Ali",
    "The classic vitality stack, completed.",
    "Fadogia,<br>meet Tongkat Ali.",
    p(
      "Fadogia Agrestis is commonly paired with Tongkat Ali, a root extract used to support healthy testosterone levels, energy and physical performance.",
    ) + p("Add it to complete the classic vitality stack.", 24),
    prod.tongkat,
    "Eurycoma longifolia root extract.",
    [
      "Fadogia, meet Tongkat Ali.",
      "Fadogia Agrestis is commonly paired with Tongkat Ali.",
    ],
  );

  stack(
    "xs_nmn",
    "Cross-sell · NMN → TMG",
    "The partner to your NMN",
    "Why TMG is built for NMN stacks.",
    "The partner<br>to your NMN.",
    p(
      "TMG is the methylation partner built for NMN stacks. Our Enteric Sustained-Release&reg; TMG releases gradually through the day to support healthy methylation.",
    ) + p("Add it to your next order to complete the stack.", 24),
    prod.tmg,
    "The methylation partner for NMN.",
    [
      "The partner to your NMN.",
      "TMG is the methylation partner built for NMN stacks.",
    ],
  );

  stack(
    "xs_tmg",
    "Cross-sell · TMG → NMN",
    "Complete your NMN stack",
    "TMG was made to be paired.",
    "Complete the stack.",
    p(
      "TMG is designed to sit beside NMN. Our Enteric Sustained-Release&reg; NMN is protected from stomach acid for steadier NAD+ support through the day.",
    ) + p("Pair the two for the full stack.", 24),
    prod.nmn,
    `${m.nmnDose} per serving. Enteric sustained-release.`,
    ["Complete the stack.", "TMG is designed to sit beside NMN."],
  );

  stack(
    "xs_training",
    "Cross-sell · Training → Creatine",
    "The training-day essential",
    "One of the most researched supplements there is.",
    "The training-day<br>essential.",
    p(
      "For training stacks, creatine monohydrate is the foundation: one of the most researched supplements for strength on training days, and for brain energy the rest of the week.",
    ) + p("It sits naturally beside your order.", 24),
    prod.creatine,
    "Pharmaceutical-grade creatine monohydrate.",
    [
      "The training-day essential.",
      "Creatine monohydrate: one of the most researched supplements for strength and brain energy.",
    ],
  );

  stack(
    "xs_berberine",
    "Cross-sell · Berberine → Inositol",
    "A steady partner for Berberine",
    "Two sustained-release formulas for metabolic wellness.",
    "A steady partner<br>for Berberine.",
    p(
      "Berberine and Inositol are both part of our metabolic range, and both use Enteric Sustained-Release&reg; capsules for steady support through the day.",
    ) + p("Inositol supports insulin signalling and metabolic balance.", 24),
    prod.inositol,
    "Enteric sustained-release.",
    [
      "A steady partner for Berberine.",
      "Inositol supports insulin signalling and metabolic balance.",
    ],
  );

  stack(
    "xs_ashwagandha",
    "Cross-sell · Ashwagandha → Magtein",
    "For calmer evenings",
    "The wind-down pairing.",
    "For calmer<br>evenings.",
    p(
      "KSM-66&reg; Ashwagandha supports stress resilience. A natural evening partner is Magtein&reg; Magnesium L-Threonate, a brain-focused form of magnesium for focus and wind-down.",
    ) + p("Together, an evening routine that is simple to keep.", 24),
    prod.magtein,
    "Brain-focused magnesium.",
    [
      "For calmer evenings.",
      "A natural evening partner for KSM-66 Ashwagandha: Magtein Magnesium L-Threonate.",
    ],
  );

  // ── VIP / Nth order thank-you ─────────────────────────────────────────
  const vip = (key, n, word, headline, copy, textLines) =>
    add(
      key,
      `VIP · ${word} order thank-you`,
      `Your ${word} order. Thank you.`,
      "A short note from Joseph, our founder.",
      hero(
        "about_-1.webp",
        "AlphaMens Lab",
        `${D}/pages/about`,
        900,
        "center",
      ) +
        space(28) +
        intro(
          `Order no. ${n}`,
          headline,
          copy +
            `<p style="margin:8px 0 2px 0;font-family:${F};font-size:16px;line-height:26px;color:${C.ink};">With thanks,<br>Joseph Manus</p><p style="margin:0;font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">Founder, AlphaMens Lab</p>`,
        ) +
        cta(
          "Shop your favourites",
          firstItem,
          small("Reply to this email any time. It comes straight to us."),
        ) +
        space(40) +
        pillars(),
      [
        ...textLines,
        "",
        "With thanks,",
        "Joseph Manus",
        "Founder, AlphaMens Lab",
      ],
    );

  vip(
    "vip_3",
    3,
    "third",
    "Three orders in.<br>Thank you.",
    p(
      "Your third order has just come through, and we wanted to say thank you, properly.",
    ) +
      p(
        "A third order means the routine is working for you, and that matters more to us than anything we could put in an ad. If there is anything we can do better, or a formula you would like us to make next, simply reply. We read every message.",
      ),
    [
      "Three orders in. Thank you.",
      "Your third order has just come through. If there is anything we can do better, simply reply. We read every message.",
    ],
  );

  vip(
    "vip_5",
    5,
    "fifth",
    "Five orders.<br>You are part of this.",
    p(
      "Five orders is not a habit any more. It is part of how you look after yourself, and we are grateful to be part of it.",
    ) +
      p(
        "Customers like you shape what we make next. If you have a question about your routine, or an idea for us, reply to this email and it will come straight to our team.",
      ),
    [
      "Five orders. You are part of this.",
      "Customers like you shape what we make next. Reply any time.",
    ],
  );

  vip(
    "vip_10",
    10,
    "tenth",
    "Ten orders.<br>Thank you, sincerely.",
    p(
      "Ten orders. Very few people reach this, and every one of them has helped build AlphaMens Lab into what it is today.",
    ) +
      p(
        "Thank you for your trust. If there is ever anything you need, from a question about your stack to an order that needs attention, reply here and we will look after it personally.",
      ),
    [
      "Ten orders. Thank you, sincerely.",
      "If there is ever anything you need, reply here and we will look after it personally.",
    ],
  );

  return E;
}
const AML_MARKETS = {
  NZ: {
    label: "NZ",
    domain: "https://alphamenslab.co.nz",
    host: "alphamenslab.co.nz",
    ship: "NZ$99",
    country: "New Zealand",
    address: "Level 26, HSBC Tower, 188 Quay Street, Auckland CBD, New Zealand",
    wbCode: "WELCOMEBACK-RVQ-7MZ",
    wbPct: "20%",
    nmnDose: "600 mg",
  },
  AU: {
    label: "AU",
    domain: "https://alphamenslab.com.au",
    host: "alphamenslab.com.au",
    ship: "A$99",
    country: "Australia",
    address: "Level 19, Chifley Tower, 2 Chifley Square, NSW 2000 Australia",
    wbCode: "WELCOMEBACK",
    wbPct: "10%",
    nmnDose: "300 mg",
  },
};
if (typeof module !== "undefined")
  module.exports = { amlGrowthFlows, AML_MARKETS };
