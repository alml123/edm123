/**
 * Rewrite Matchá post-purchase #2 email (emtpl_2909f326…) as a clean
 * brand thank-you: 15% MATCHABACK15 — no Better Together Event / half-price.
 * Hard-scoped to store_56c01479… only.
 *
 * Usage (DATABASE_URL): node scripts/rewrite-matcha-postpurchase-next-tin.mjs
 */
import pg from "pg";

const STORE_ID = "store_56c01479c0c8482c947876cabd0f4350";
const FLOW_ID = "emflow_5bd52cc74f84aa26199a2d29";
const TPL_ID = "emtpl_2909f32617d9e55fedcb6af1";
const CODE = "MATCHABACK15";

const SUBJECT = "For your next tin — 15% off with MATCHABACK15";
const PREVIEW =
  "A quiet thank-you after your order. Use MATCHABACK15 for 15% off when you’re ready.";
const FLOW_SUBJECT = SUBJECT;
const FLOW_PREVIEW = "When the whisk calls again: 15% off with MATCHABACK15.";

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>{{subject}}</title>
  <style>
    @media only screen and (max-width:620px) {
      .frame { width:100% !important; }
      .pad { padding-left:24px !important; padding-right:24px !important; }
      .hero { font-size:28px !important; line-height:1.25 !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f6f1e8;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${PREVIEW}&#847;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#f6f1e8;width:100%;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" class="frame" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;border-collapse:collapse;background:#ffffff;">
          <tr>
            <td align="center" class="pad" style="padding:32px 40px 20px;border-bottom:1px solid #e8dfd0;">
              <a href="{{store_url}}" style="text-decoration:none;color:#472f18;">
                {{#if email_logo_url}}
                <img src="{{email_logo_url}}" width="120" alt="{{store_name}}" style="display:block;border:0;width:120px;max-width:100%;height:auto;" />
                {{else}}
                <span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;letter-spacing:0.08em;">{{store_name}}</span>
                {{/if}}
              </a>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:40px 40px 12px;">
              <p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:14px;line-height:1.6;color:#6b5846;letter-spacing:0.12em;text-transform:uppercase;">After your order</p>
              <h1 class="hero" style="margin:0 0 22px;font-family:Georgia,'Times New Roman',serif;font-size:34px;line-height:1.2;font-weight:normal;color:#2c2118;">
                Settling into the ritual
              </h1>
              <p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7;color:#3d3228;">
                {{#if first_name}}Hi {{first_name}},{{else}}Hi there,{{/if}}
              </p>
              <p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7;color:#3d3228;">
                By now your Matchá should be finding its place — morning whisk, afternoon latte, or a quiet cup at the end of the day. We hope it feels like yours.
              </p>
              <p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7;color:#3d3228;">
                If you’ve already shared a moment with us, thank you. Those little glimpses of how Matchá lives in your kitchen mean more than any campaign slogan. And if you’re simply enjoying it privately — that’s perfect too.
              </p>
              <p style="margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:17px;line-height:1.7;color:#3d3228;">
                When the tin starts to feel light, here’s a small thank-you for the next one.
              </p>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:8px 40px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#472f18;">
                <tr>
                  <td align="center" style="padding:28px 24px;">
                    <p style="margin:0 0 10px;font-family:Georgia,'Times New Roman',serif;font-size:12px;letter-spacing:0.18em;text-transform:uppercase;color:#efe4d2;">Your thank-you code</p>
                    <p style="margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:36px;line-height:1.1;letter-spacing:0.08em;color:#fff4cd;">${CODE}</p>
                    <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.5;color:#efe4d2;">15% off your next Matchá order · once per customer</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:0 40px 36px;" align="center">
              <a href="{{store_url}}/collections/matcha-tin" style="display:inline-block;padding:14px 28px;background:#2c2118;color:#fff4cd;font-family:Georgia,'Times New Roman',serif;font-size:15px;letter-spacing:0.06em;text-decoration:none;">
                Shop the next tin
              </a>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:0 40px 40px;">
              <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.7;color:#6b5846;">
                No rush — the code will be waiting when you’re ready to refill. Until then, enjoy the cup in front of you.
              </p>
              <p style="margin:22px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.7;color:#3d3228;">
                With care,<br />The Matchá team
              </p>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:24px 40px;border-top:1px solid #e8dfd0;background:#faf7f2;">
              <p style="margin:0 0 10px;font-family:Georgia,'Times New Roman',serif;font-size:13px;line-height:1.6;color:#6b5846;">
                © {{current_year}} {{store_name}}
              </p>
              <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:13px;line-height:1.6;color:#6b5846;">
                <a href="{{preferences_url}}" style="color:#472f18;">Update preferences</a>
                &nbsp;·&nbsp;
                <a href="{{unsubscribe_url}}" style="color:#472f18;">Unsubscribe</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const TEXT = `Settling into the ritual

{{#if first_name}}Hi {{first_name}},{{else}}Hi there,{{/if}}

By now your Matchá should be finding its place — morning whisk, afternoon latte, or a quiet cup at the end of the day. We hope it feels like yours.

If you've already shared a moment with us, thank you. And if you're simply enjoying it privately — that's perfect too.

When the tin starts to feel light, here's a small thank-you for the next one:

${CODE}
15% off your next Matchá order (once per customer)

Shop: {{store_url}}/collections/matcha-tin

No rush — the code will be waiting when you're ready to refill.

With care,
The Matchá team

Update preferences: {{preferences_url}}
Unsubscribe: {{unsubscribe_url}}
`;

function walk(steps) {
  for (const step of steps || []) {
    if (
      step.type === "email" &&
      String(step.step_id || "").includes("better")
    ) {
      step.name = "Next tin thank-you (15%)";
      step.subject_override = FLOW_SUBJECT;
      step.preview_text_override = FLOW_PREVIEW;
    }
    if (step.true_branch) walk(step.true_branch);
    if (step.false_branch) walk(step.false_branch);
  }
}

function assertClean(label, content) {
  const bad =
    /BETTER TOGETHER EVENT|Better Together Event|MATCHABT50|HALF PRICE|half[- ]?price|No Code Needed|Buy One\.|Get the Second|50%\s*OFF|half the price/i;
  const m = String(content || "").match(bad);
  if (m) throw new Error(`${label} still contains forbidden phrase: ${m[0]}`);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query("BEGIN");

assertClean("html", HTML);
assertClean("text", TEXT);

await client.query(
  `update email_template
   set name=$2, subject=$3, preview_text=$4, html_content=$5, text_content=$6, updated_at=now()
   where id=$1 and store_id=$7`,
  [
    TPL_ID,
    "Post-purchase · next tin thank-you",
    SUBJECT,
    PREVIEW,
    HTML,
    TEXT,
    STORE_ID,
  ],
);

const versions = await client.query(
  `select v.id from email_template_version v
   join email_template t on t.id=v.template_id
   where t.id=$1 and t.store_id=$2
   for update of v`,
  [TPL_ID, STORE_ID],
);
for (const row of versions.rows) {
  await client.query(
    `update email_template_version
     set subject=$2, preview_text=$3, compiled_html=$4, compiled_text=$5
     where id=$1`,
    [row.id, SUBJECT, PREVIEW, HTML, TEXT],
  );
}

const flow = (
  await client.query(
    `select published_version_id, draft_version_id from email_flow where id=$1 and store_id=$2 for update`,
    [FLOW_ID, STORE_ID],
  )
).rows[0];
if (!flow) throw new Error("flow missing");

for (const vid of [
  ...new Set(
    [flow.published_version_id, flow.draft_version_id].filter(Boolean),
  ),
]) {
  const v = (
    await client.query(
      `select compiled_steps, graph_document from email_flow_version where id=$1 for update`,
      [vid],
    )
  ).rows[0];
  const steps = structuredClone(v.compiled_steps);
  walk(steps);
  await client.query(
    `update email_flow_version set compiled_steps=$2::jsonb where id=$1`,
    [vid, JSON.stringify(steps)],
  );
}

await client.query("COMMIT");
console.log(
  JSON.stringify(
    { ok: true, code: CODE, templateId: TPL_ID, subject: SUBJECT },
    null,
    2,
  ),
);
await client.end();
