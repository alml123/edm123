/**
 * Publish the AlphaMens Lab AU Ermes welcome popup (HTML mode) and optionally
 * re-apply Welcome #1 with WELCOME10 via aml-fix-hardcoded-products.
 *
 * AU only — never touches NZ / Matchá stores.
 *
 * Usage:
 *   DATABASE_URL=… npx tsx scripts/aml-au-welcome-popup.ts
 *   DATABASE_URL=… npx tsx scripts/aml-au-welcome-popup.ts --apply-welcome-offer
 */
import { createId } from "../packages/core/src/ids.ts";
import {
  AML_NZ_POPUP_GOALS,
  SIGNUP_FORM_SCHEMA_VERSION,
} from "../packages/core/src/index.ts";
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";

const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const NZ = "store_legacy_primary";
const MATCHA_GUARD = "store_56";
const FORM_NAME = "AU · Welcome offer popup";

/**
 * AU Shopify Files CDN only. Pass via env after uploading to the AU shop
 * (alpha-mens-lab-nz.myshopify.com). Never reuse the NZ shop files CDN.
 *
 *   AU_POPUP_SIDE_IMAGE='https://cdn.shopify.com/s/files/.../aml-au-welcome-popup-side.png?v=...' \
 *     npx tsx scripts/aml-au-welcome-popup.ts
 */
const SIDE_IMAGE = (process.env.AU_POPUP_SIDE_IMAGE ?? "").trim();
const NZ_FILES_CDN_MARKER = "cdn.shopify.com/s/files/1/0740/1986/4887/";

/** Compact modal width — reference Klaviyo popup, not a near-full-bleed card. */
const POPUP_WIDTH = 680;

function goalOptionsHtml() {
  return AML_NZ_POPUP_GOALS.map(
    (goal) =>
      `<option value="${goal.value}">${goal.label.replace(/'/g, "&#39;")}</option>`,
  ).join("");
}

function buildDocument() {
  const optInHtml = `
<div class="aml-au-popup">
  <h2 class="aml-au-popup__title">WELCOME TO ALPHAMENS LAB</h2>
  <p class="aml-au-popup__body">Premium wellness for men &amp; women. Unlock your welcome offer. Enter your email to reveal your exclusive mystery discount.</p>
  <label class="aml-au-popup__label" for="aml-nz-email">Email:</label>
  <input id="aml-nz-email" class="aml-au-popup__input" type="email" name="email" required placeholder="Enter your email address" autocomplete="email" />
  <label class="aml-au-popup__label" for="aml-nz-goal">What are you looking to support?</label>
  <select id="aml-nz-goal" class="aml-au-popup__select" name="goal" required>
    <option value="" disabled selected>Select an option...</option>
    ${goalOptionsHtml()}
  </select>
  <button class="aml-au-popup__submit" type="submit">REVEAL MY DISCOUNT →</button>
  <p class="aml-au-popup__fine">No spam — just new releases, useful insights and offers worth opening.</p>
</div>`.trim();

  const successHtml = `
<div class="aml-au-popup aml-au-popup--success">
  <h2 class="aml-au-popup__title">Thanks for joining!</h2>
  <p class="aml-au-popup__body">Your welcome offer just landed in your inbox</p>
</div>`.trim();

  const alreadyHtml = `
<div class="aml-au-popup aml-au-popup--success">
  <h2 class="aml-au-popup__title">You're already on the list</h2>
  <p class="aml-au-popup__body">Check your inbox for your welcome offer — or explore the range whenever you're ready.</p>
</div>`.trim();

  /** Matchá-style left-rail tab; click opens the compact welcome popup. */
  const teaserHtml = `
<div class="aml-nz-teaser" data-ermes-teaser-rail>
  <button type="button" class="aml-nz-teaser__dismiss" data-ermes-welcome-teaser-dismiss aria-label="Dismiss offer tab">×</button>
  <span class="aml-nz-teaser__label">REVEAL MY DISCOUNT</span>
</div>`.trim();

  const css = `
/* Shell: keep the modal compact and 50/50 like the approved screenshots. */
.ermes-welcome__dialog{
  border-radius:4px;
  max-height:min(400px, calc(100dvh - 2rem));
  overflow:hidden;
  width:min(100%, var(--ermes-welcome-max-width, 680px));
}
.ermes-welcome__close{
  color:#fff;
  font-size:1.35rem;
  height:2rem;
  left:0.35rem;
  right:auto;
  text-shadow:0 1px 3px rgba(0,0,0,.55);
  top:0.35rem;
  width:2rem;
}
.ermes-welcome__image{
  display:block;
  height:100%;
  max-height:400px;
  min-height:340px;
  object-fit:cover;
  object-position:center;
}
@media (min-width:750px){
  .ermes-welcome__dialog:has(.ermes-welcome__image:not([hidden])){
    grid-template-columns:1fr 1fr;
  }
}
@media (max-width:749px){
  .ermes-welcome__dialog{max-height:92dvh;overflow:auto}
  .ermes-welcome__image{height:9.5rem;max-height:9.5rem;min-height:0}
  .ermes-welcome__close{color:#111;text-shadow:none}
}

/* Right panel form — beige canvas is on the dialog background. */
.aml-au-popup{
  box-sizing:border-box;
  color:#111;
  font-family:Arial,Helvetica,sans-serif;
  padding:26px 28px 22px;
  text-align:left;
}
.aml-au-popup__title{
  color:#111;
  font-size:20px;
  font-weight:800;
  letter-spacing:0.02em;
  line-height:1.15;
  margin:0 0 10px;
  text-transform:uppercase;
}
.aml-au-popup__body{
  color:#222;
  font-size:13px;
  line-height:1.45;
  margin:0 0 14px;
}
.aml-au-popup__label{
  color:#111;
  display:block;
  font-size:12px;
  font-weight:700;
  margin:0 0 5px;
}
.aml-au-popup__input,
.aml-au-popup__select{
  background:#fff;
  border:1px solid #d0d0d0;
  border-radius:6px;
  box-sizing:border-box;
  color:#111;
  display:block;
  font-size:13px;
  height:40px;
  margin:0 0 12px;
  padding:0 12px;
  width:100%;
}
.aml-au-popup__select{appearance:auto}
.aml-au-popup__submit{
  background:#111;
  border:0;
  border-radius:6px;
  color:#fff;
  cursor:pointer;
  display:block;
  font-size:12px;
  font-weight:700;
  height:42px;
  letter-spacing:0.05em;
  margin:4px 0 12px;
  text-transform:uppercase;
  width:100%;
}
.aml-au-popup__fine{
  color:#666;
  font-size:10px;
  line-height:1.4;
  margin:0;
  text-align:center;
}
.aml-au-popup--success{
  align-items:center;
  display:flex;
  flex-direction:column;
  justify-content:center;
  min-height:340px;
  padding:28px 24px;
  text-align:center;
}
.aml-au-popup--success .aml-au-popup__title{
  font-size:26px;
  font-weight:800;
  letter-spacing:0;
  margin:0 0 10px;
  text-transform:none;
}
.aml-au-popup--success .aml-au-popup__body{
  font-size:14px;
  margin:0;
}
@media (max-width:749px){
  .aml-au-popup{padding:18px 16px 16px}
  .aml-au-popup__title{font-size:18px}
  .aml-au-popup--success{min-height:0;padding:36px 16px}
  .aml-au-popup--success .aml-au-popup__title{font-size:22px}
}

/* Left-rail teaser — Matchá pattern, AML black + beige type. */
.ermes-welcome-teaser{
  background:#111111 !important;
  color:#F2EBE3 !important;
  border:0 !important;
  border-radius:0 10px 10px 0 !important;
  box-shadow:0 8px 24px rgba(0,0,0,.22) !important;
  bottom:auto !important;
  top:50% !important;
  right:auto !important;
  left:0 !important;
  transform:translateY(-50%) !important;
  animation:none !important;
  width:42px !important;
  max-width:42px !important;
  inline-size:42px !important;
  min-height:200px !important;
  padding:22px 0 18px !important;
  writing-mode:horizontal-tb !important;
  overflow:visible !important;
}
.ermes-welcome-teaser .aml-nz-teaser{
  position:relative;
  display:flex;
  align-items:center;
  justify-content:center;
  width:100%;
  min-height:160px;
  writing-mode:horizontal-tb;
}
.ermes-welcome-teaser .aml-nz-teaser__dismiss{
  position:absolute;
  top:-14px;
  left:50%;
  transform:translateX(-50%);
  width:18px;
  height:18px;
  border:0;
  border-radius:999px;
  background:#fff;
  color:#111;
  font-size:12px;
  line-height:18px;
  padding:0;
  cursor:pointer;
  z-index:3;
}
.ermes-welcome-teaser .aml-nz-teaser__label{
  margin:0;
  padding:0;
  color:#F2EBE3 !important;
  font-family:Arial,Helvetica,sans-serif !important;
  font-size:11px !important;
  font-weight:700 !important;
  letter-spacing:0.14em;
  line-height:1.1;
  text-transform:uppercase;
  white-space:nowrap;
  writing-mode:vertical-lr;
  text-orientation:mixed;
  transform:none !important;
}
@media (max-width:749px){
  .ermes-welcome-teaser{
    min-height:170px !important;
    width:36px !important;
    max-width:36px !important;
    inline-size:36px !important;
    padding:18px 0 14px !important;
  }
  .ermes-welcome-teaser .aml-nz-teaser__label{font-size:10px !important}
}
`.trim();

  return {
    schema_version: SIGNUP_FORM_SCHEMA_VERSION,
    mode: "html" as const,
    html: optInHtml,
    css,
    styles: {
      image_url: SIDE_IMAGE,
      image_on_mobile: false,
      accent: "#111111",
      background: "#F2EBE3",
      width: POPUP_WIDTH,
      textColor: "#111111",
      headingColor: "#111111",
      buttonBackground: "#111111",
      buttonColor: "#FFFFFF",
      buttonRadius: 6,
      fontFamily: "Arial, Helvetica, sans-serif",
    },
    targeting: {
      delay_ms: 15000,
      cooldown_days: 14,
      hide_when_logged_in: false,
      hide_after_submit: true,
      trigger_match: "any" as const,
      triggers: ["time" as const, "scroll" as const, "exit_intent" as const],
      scroll_percent: 50,
      devices: ["desktop" as const, "mobile" as const],
      close_button_devices: ["desktop" as const, "mobile" as const],
      dismiss_on_outside_devices: ["desktop" as const, "mobile" as const],
    },
    steps: [
      {
        id: "step_teaser_au",
        kind: "teaser" as const,
        blocks: [
          {
            id: "blk_teaser_html",
            type: "html" as const,
            text: teaserHtml,
          },
        ],
      },
      {
        id: "step_opt_in_au",
        kind: "opt_in" as const,
        blocks: [],
      },
      {
        id: "step_success_au",
        kind: "success" as const,
        blocks: [
          {
            id: "blk_success_html",
            type: "html" as const,
            text: successHtml,
          },
        ],
      },
      {
        id: "step_already_au",
        kind: "already_subscribed" as const,
        blocks: [
          {
            id: "blk_already_html",
            type: "html" as const,
            text: alreadyHtml,
          },
        ],
      },
    ],
  };
}

async function assertAuOnly(storeId: string) {
  if (storeId !== AU) {
    throw new Error(`Refusing non-AU store_id=${storeId}`);
  }
  if (storeId.startsWith(MATCHA_GUARD) || storeId === NZ) {
    throw new Error(`Isolation guard tripped for store_id=${storeId}`);
  }
}

function assertAuSideImage(url: string) {
  if (!url) {
    throw new Error(
      "Set AU_POPUP_SIDE_IMAGE to an AU Shopify Files CDN URL before seeding the popup.",
    );
  }
  if (
    url.includes(NZ_FILES_CDN_MARKER) ||
    /klaviyomail\.com/i.test(url) ||
    /alphamenslabnz/i.test(url)
  ) {
    throw new Error(
      "Refusing NZ/Klaviyo side image URL for AU popup (hard isolation).",
    );
  }
  if (!/^https:\/\/cdn\.shopify\.com\/s\/files\//i.test(url)) {
    throw new Error(
      "AU popup side image must be a Shopify Files CDN https URL.",
    );
  }
}

async function publishAuPopup() {
  assertAuSideImage(SIDE_IMAGE);
  await assertAuOnly(AU);
  const service = getMessagingService();
  const pool = getPool();

  const existing = await pool.query(
    `SELECT id, status, store_id, name
     FROM signup_form
     WHERE store_id = $1 AND deleted_at IS NULL AND name = $2
     ORDER BY updated_at DESC
     LIMIT 1`,
    [AU, FORM_NAME],
  );

  const document = buildDocument();
  let formId: string;

  if (existing.rows[0]?.id) {
    formId = String(existing.rows[0].id);
    await service.updateSignupForms({
      id: formId,
      name: FORM_NAME,
      type: "popup",
      document,
      _publish: true,
    });
    console.log(
      JSON.stringify({ action: "updated_published", formId, storeId: AU }),
    );
  } else {
    const id = createId("form");
    const [created] = await service.createSignupForms([
      {
        id,
        store_id: AU,
        name: FORM_NAME,
        type: "popup",
        status: "published",
        document,
      },
    ]);
    formId = String(created.id);
    console.log(
      JSON.stringify({ action: "created_published", formId, storeId: AU }),
    );
  }

  const active = await service.getActiveOverlaySignupForm(AU);
  console.log(
    JSON.stringify({
      activeOverlay: active
        ? {
            id: active.id,
            name: active.name,
            status: active.status,
            mode: (active.document as { mode?: string } | null)?.mode,
            hasGoalSelect: String(
              (active.document as { html?: string } | null)?.html ?? "",
            ).includes('name="goal"'),
            hasTeaser: Array.isArray(
              (active.document as { steps?: Array<{ kind?: string }> } | null)
                ?.steps,
            )
              ? (
                  active.document as {
                    steps: Array<{ kind?: string; blocks?: unknown[] }>;
                  }
                ).steps.some(
                  (step) =>
                    step.kind === "teaser" &&
                    Array.isArray(step.blocks) &&
                    step.blocks.length > 0,
                )
              : false,
            image_url: (
              active.document as { styles?: { image_url?: string } } | null
            )?.styles?.image_url,
          }
        : null,
    }),
  );
  return formId;
}

async function main() {
  const applyOffer = process.argv.includes("--apply-welcome-offer");
  const formId = await publishAuPopup();
  if (applyOffer) {
    console.log(
      JSON.stringify({
        note: "Run separately: npx tsx scripts/aml-fix-hardcoded-products.ts --market=NZ",
        reason: "Welcome #1 now includes offerNz WELCOME10 in that script",
        formId,
      }),
    );
  }
  await getPool().end();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await getPool().end();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
