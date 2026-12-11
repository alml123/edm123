// AlphaMens Lab flow emails v2 ("editorial" system, matches alphamenslab.co.nz / .com.au).
// Pure builder: amlV2(market) -> [{ key, name, subject, preview_text, html, text_content, category }].
// Used from the Ermes admin (browser) to create NEW draft templates. Never edits existing ones.
function amlV2(m) {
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
<a href="https://www.instagram.com/alphamenslab/" style="color:#FFFFFF;text-decoration:none;">Instagram</a>&nbsp;&nbsp; &middot; &nbsp;&nbsp;<a href="https://www.facebook.com/profile.php?id=61559989541522" style="color:#FFFFFF;text-decoration:none;">Facebook</a>&nbsp;&nbsp; &middot; &nbsp;&nbsp;<a href="${D}" style="color:#FFFFFF;text-decoration:none;">${m.host}</a></p>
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
  const add = (key, nameSuffix, category, subject, preview, body, textLines) =>
    E.push({
      key,
      name: `【草稿·待确认】${m.label} · ${nameSuffix} · v2`,
      category,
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

  // 1. Welcome #1
  add(
    "welcome_1",
    "Welcome #1",
    "lifecycle",
    "Welcome to AlphaMens Lab",
    "Your 10% welcome code is inside: WELCOME10.",
    hero("hero_desktop.png", "AlphaMens Lab formulas", `${D}/collections/all`) +
      space(28) +
      intro(
        "Welcome",
        "Feel better.<br>Perform better.",
        p(
          "Thank you for joining us. AlphaMens Lab makes science-led supplements for men and women: research-backed ingredients, transparent doses and nothing you do not need.",
        ) + p("To begin, here is 10% off your first order.", 8),
      ) +
      code(
        "WELCOME10",
        "Your welcome code",
        "10% off one-time purchases &middot; Apply at checkout",
      ) +
      cta("Shop all formulas", `${D}/collections/all`) +
      rule("48px 48px 32px 48px") +
      pad(
        eyebrow("Shop by goal") +
          h2("Find the right support.") +
          small("Start with what matters most to you.", 24),
      ) +
      goals() +
      space(20) +
      pillars(),
    [
      "Welcome to AlphaMens Lab.",
      "Science-led supplements for men and women.",
      "",
      "Your welcome code: WELCOME10 (10% off one-time purchases).",
      `Shop: ${D}/collections/all`,
    ],
  );

  // 2. Welcome #2
  add(
    "welcome_2",
    "Welcome #2",
    "lifecycle",
    "How we make every formula",
    "Science-led. Independently tested. Backed by a 45-day guarantee.",
    hero(
      "capsules_a139d54a-a25f-4e11-b97f-a8f83effeee5.webp",
      "An AlphaMens Lab capsule",
      `${D}/pages/about`,
      1000,
      "center",
    ) +
      space(28) +
      intro(
        "The AlphaMens Lab standard",
        "Built differently.",
        p(
          "Most supplements hide behind blends and vague labels. We do the opposite: one clear purpose per formula, studied ingredients in forms your body can use, and doses printed plainly on every bottle.",
        ) +
          p(
            "Then every batch is checked by independent, accredited labs before it reaches you.",
            8,
          ),
      ) +
      cta("Discover our story", `${D}/pages/about`) +
      space(36) +
      pillars() +
      collections("Where most people start") +
      cta(
        "Shop all formulas",
        `${D}/collections/all`,
        small("Your WELCOME10 code still applies to your first order."),
      ),
    [
      "Built differently.",
      "One clear purpose per formula. Studied ingredients. Transparent doses. Independently tested.",
      "",
      `Our story: ${D}/pages/about`,
      `Shop: ${D}/collections/all`,
    ],
  );

  // 3. Abandoned cart #1
  add(
    "cart_1",
    "Abandoned cart #1",
    "lifecycle",
    "You left something behind",
    "Your selection is saved, ready when you are.",
    intro(
      "Your cart",
      "Still on your mind?",
      p(
        "We have saved your selection, so you can pick up exactly where you left off.",
        24,
      ),
    ) +
      items(cartHref) +
      cta("Return to cart", cartHref) +
      trustLine(),
    [
      "Still on your mind?",
      "We have saved your selection.",
      `Return to cart: ${D}/cart`,
    ],
  );

  // 4. Abandoned cart #2
  add(
    "cart_2",
    "Abandoned cart #2",
    "lifecycle",
    "10% off what is in your cart",
    `Use CART10 at checkout. Free shipping over ${m.ship}.`,
    intro(
      "Your cart",
      "Take 10% off your selection.",
      p(
        "Your selection is still saved. If you were on the fence, take 10% off with the code below. And with our 45-day money-back guarantee, there is no risk in trying.",
        24,
      ),
    ) +
      items(cartHref) +
      space(28) +
      code(
        "CART10",
        "Your code",
        "10% off one-time purchases &middot; Apply at checkout",
      ) +
      cta("Complete my order", cartHref) +
      trustLine(),
    [
      "Take 10% off your selection.",
      "Use code CART10 for 10% off one-time purchases.",
      `Return to cart: ${D}/cart`,
    ],
  );

  // 5. Abandoned checkout #1
  add(
    "checkout_1",
    "Abandoned checkout #1",
    "lifecycle",
    "Your order is one step away",
    "We have kept your checkout open.",
    intro(
      "Checkout",
      "One step away.",
      p(
        "Your details are saved and your checkout is still open. Complete it in under a minute.",
        24,
      ),
    ) +
      items(checkoutHref) +
      cta("Complete checkout", checkoutHref) +
      trustLine(),
    [
      "One step away.",
      "Your checkout is still open.",
      `Complete checkout: ${D}/checkout`,
    ],
  );

  // 6. Abandoned checkout #2
  add(
    "checkout_2",
    "Abandoned checkout #2",
    "lifecycle",
    "Before you decide",
    "45-day money-back guarantee on every order.",
    intro(
      "Checkout",
      "Before you decide.",
      p(
        "Choosing a supplement should feel certain. So every AlphaMens Lab order comes with a 45-day money-back guarantee: try it properly, and if it is not for you, we will make it right.",
        24,
      ),
    ) +
      items(checkoutHref) +
      cta("Complete checkout", checkoutHref) +
      space(40) +
      pillars(),
    [
      "Before you decide.",
      "Every order comes with a 45-day money-back guarantee.",
      `Complete checkout: ${D}/checkout`,
    ],
  );

  // 7. First purchase #1
  const rules = () => {
    const r = (n, t, s) =>
      `<tr><td width="44" valign="top" style="padding:16px 0;border-top:1px solid ${C.line};font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">${n}</td><td valign="top" style="padding:16px 0;border-top:1px solid ${C.line};font-family:${F};"><p style="margin:0 0 4px 0;font-size:15px;line-height:21px;font-weight:500;color:${C.ink};">${t}</p><p style="margin:0;font-size:14px;line-height:21px;color:${C.muted};">${s}</p></td></tr>`;
    return `<tr><td class="px" style="padding:0 48px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
${r("01", "Follow the label", "Take the serving shown on the bottle. More is not better.")}
${r("02", "Same time, every day", "Pair it with something you already do, like breakfast or your morning coffee.")}
${r("03", "Give it a few weeks", "Most routines are built over weeks, not days. Consistency is what counts.")}
</table></td></tr>`;
  };
  add(
    "first_1",
    "First purchase #1",
    "flow",
    "Getting the most from your first order",
    "Three simple rules for a routine that works.",
    hero(
      "02-magtein-lifestyle.webp",
      "AlphaMens Lab Magtein",
      `${D}/blogs/news`,
      1000,
    ) +
      space(28) +
      intro(
        "Your first order",
        "Start simple.",
        p(
          "Thank you for choosing AlphaMens Lab. While your order makes its way to you, here is how to get the most from it.",
          24,
        ),
      ) +
      rules() +
      rule("36px 48px 28px 48px") +
      pad(eyebrow("In your order")) +
      items(`${D}/collections/all`) +
      cta(
        "Read our guides",
        `${D}/blogs/news`,
        small("Questions about your routine? Simply reply to this email."),
      ),
    [
      "Start simple.",
      "01 Follow the label. 02 Same time, every day. 03 Give it a few weeks.",
      `Guides: ${D}/blogs/news`,
    ],
  );

  // 8. First purchase #2
  add(
    "first_2",
    "First purchase #2",
    "flow",
    "Consistency is the formula",
    "Small habits, done daily, are what matter.",
    hero(
      "09-glutathione--lifestyle.webp",
      "AlphaMens Lab Glutathione",
      firstItem,
      1100,
    ) +
      space(28) +
      intro(
        "Your routine",
        "Consistency is the formula.",
        p(
          "A week in, the habit is forming. The people who get the most from their routine are simply the ones who keep it going.",
        ) +
          p(
            "When you are ready to top up, reorder in a few clicks, or choose Subscribe &amp; Save on the product page for automatic deliveries.",
            24,
          ),
      ) +
      items(`${D}/collections/all`) +
      cta("Reorder", firstItem) +
      space(40) +
      pillars(),
    [
      "Consistency is the formula.",
      "Reorder anytime, or choose Subscribe & Save on the product page.",
      `Shop: ${D}/collections/all`,
    ],
  );

  // 9. Replenishment #1
  add(
    "rep_1",
    "Replenishment #1",
    "flow",
    "Time to restock?",
    "Keep your routine uninterrupted.",
    hero(
      "09-berberine-overhead-lifestyle.webp",
      "AlphaMens Lab Berberine",
      firstItem,
      1100,
    ) +
      space(28) +
      intro(
        "Restock",
        "Running low?",
        p(
          "Based on a typical daily serving, your bottle may be nearly finished. Reorder now so your routine is not interrupted.",
          24,
        ),
      ) +
      items(`${D}/collections/all`) +
      cta(
        "Reorder now",
        firstItem,
        small(
          `Free shipping over ${m.ship}. Timing is a guide based on label servings.`,
        ),
      ) +
      trustLine(),
    [
      "Running low?",
      "Reorder now so your routine is not interrupted.",
      `Shop: ${D}/collections/all`,
    ],
  );

  // 10. Replenishment #2
  add(
    "rep_2",
    "Replenishment #2",
    "flow",
    "A reminder before you run out",
    "Reorder in a few clicks.",
    intro(
      "Restock",
      "A gentle reminder.",
      p(
        "If you have already reordered, thank you, you can ignore this. If not, your formulas are ready when you are.",
        24,
      ),
    ) +
      items(`${D}/collections/all`) +
      cta(
        "Reorder now",
        firstItem,
        small(
          "Prefer not to think about it? Choose Subscribe &amp; Save on the product page.",
        ),
      ) +
      trustLine(),
    [
      "A gentle reminder.",
      "Your formulas are ready when you are.",
      `Shop: ${D}/collections/all`,
    ],
  );

  // 11. Win-back #1
  add(
    "wb_1",
    "Win-back #1",
    "lifecycle",
    "It has been a while",
    "Your routine, ready when you are.",
    hero(
      "about_-1.webp",
      "AlphaMens Lab",
      `${D}/collections/all`,
      900,
      "center",
    ) +
      space(28) +
      intro(
        "Welcome back",
        "Pick up where you left off.",
        p(
          "It has been a while since your last order. Here is what you chose before, along with what is new at AlphaMens Lab.",
          24,
        ),
      ) +
      items(`${D}/collections/all`) +
      cta("Shop your favourites", firstItem) +
      collections("Worth a look"),
    ["Pick up where you left off.", `Shop: ${D}/collections/all`],
  );

  // 12. Win-back #2
  add(
    "wb_2",
    "Win-back #2",
    "lifecycle",
    `${m.wbPct} off your return`,
    "A private code for returning customers.",
    intro(
      "Welcome back",
      "A private offer, just for you.",
      p(
        `We would love to have you back. Take ${m.wbPct} off your next order with the code below. It is for returning customers only, and can be used once.`,
        8,
      ),
    ) +
      code(
        m.wbCode,
        "Your return code",
        `${m.wbPct} off one-time purchases &middot; One use per customer`,
      ) +
      cta("Use my code", `${D}/collections/all`) +
      rule("44px 48px 28px 48px") +
      pad(eyebrow("Your last order")) +
      items(`${D}/collections/all`) +
      collections("Recommended for you") +
      trustLine(),
    [
      "A private offer, just for you.",
      `Code ${m.wbCode}: ${m.wbPct} off one-time purchases, one use per customer.`,
      `Shop: ${D}/collections/all`,
    ],
  );

  // 13. Sunset
  add(
    "sunset_1",
    "Sunset #1",
    "flow",
    "Should we keep in touch?",
    "One click either way.",
    intro(
      "A quick question",
      "Should we keep in touch?",
      p(
        "We have not seen you in a while, and we only want to be in your inbox if we are useful.",
      ) +
        p(
          "If you would like to keep receiving new releases, guides and offers, simply tap below. If not, you can unsubscribe at any time, no hard feelings.",
          24,
        ),
    ) +
      cta(
        "Yes, keep me subscribed",
        D,
        `<p style="margin:0;font-family:${F};font-size:13px;line-height:20px;color:${C.muted};">Or ${link("unsubscribe", "{{{unsubscribe_url}}}")}.</p>`,
      ),
    [
      "Should we keep in touch?",
      `Keep me subscribed: ${D}`,
      "Unsubscribe: {{{unsubscribe_url}}}",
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
  },
};
if (typeof module !== "undefined") module.exports = { amlV2, AML_MARKETS };
