/**
 * Publish the AlphaMens Lab NZ Ermes welcome popup (HTML mode) and optionally
 * re-apply Welcome #1 with WELCOME10 via aml-fix-hardcoded-products.
 *
 * NZ only — never touches AU / Matchá stores.
 *
 * Usage:
 *   DATABASE_URL=… npx tsx scripts/aml-nz-welcome-popup.ts
 *   DATABASE_URL=… npx tsx scripts/aml-nz-welcome-popup.ts --apply-welcome-offer
 */
import { createId } from "../packages/core/src/ids.ts";
import {
  AML_NZ_POPUP_GOALS,
  SIGNUP_FORM_SCHEMA_VERSION,
} from "../packages/core/src/index.ts";
import { getMessagingService } from "../packages/db/src/service.ts";
import { getPool } from "../packages/db/src/client.ts";

const NZ = "store_legacy_primary";
const AU = "store_9ed8cf180f344320b8366d1f5a4dfb46";
const MATCHA_GUARD = "store_56";
const FORM_NAME = "NZ · Welcome offer popup";

const APP_URL =
  process.env.APP_URL?.replace(/\/$/, "") ||
  "https://web-production-239ab321.up.railway.app";

const SIDE_IMAGE = `${APP_URL}/aml-nz-popup-side.jpg`;

function goalOptionsHtml() {
  return AML_NZ_POPUP_GOALS.map(
    (goal) =>
      `<option value="${goal.value}">${goal.label.replace(/'/g, "&#39;")}</option>`,
  ).join("");
}

function buildDocument() {
  const optInHtml = `
<div class="aml-nz-popup">
  <h2 class="aml-nz-popup__title">WELCOME TO ALPHAMENS LAB</h2>
  <p class="aml-nz-popup__body">Premium wellness for men &amp; women. Unlock your welcome offer. Enter your email to reveal your exclusive mystery discount.</p>
  <label class="aml-nz-popup__label" for="aml-nz-email">Email:</label>
  <input id="aml-nz-email" class="aml-nz-popup__input" type="email" name="email" required placeholder="Enter your email address" autocomplete="email" />
  <label class="aml-nz-popup__label" for="aml-nz-goal">What are you looking to support?</label>
  <select id="aml-nz-goal" class="aml-nz-popup__select" name="goal" required>
    <option value="" disabled selected>Select an option...</option>
    ${goalOptionsHtml()}
  </select>
  <button class="aml-nz-popup__submit" type="submit">REVEAL MY DISCOUNT →</button>
  <p class="aml-nz-popup__fine">No spam — just new releases, useful insights and offers worth opening.</p>
</div>`.trim();

  const successHtml = `
<div class="aml-nz-popup aml-nz-popup--success">
  <h2 class="aml-nz-popup__title">Thanks for joining!</h2>
  <p class="aml-nz-popup__body">Your welcome offer just landed in your inbox</p>
</div>`.trim();

  const alreadyHtml = `
<div class="aml-nz-popup aml-nz-popup--success">
  <h2 class="aml-nz-popup__title">You're already on the list</h2>
  <p class="aml-nz-popup__body">Check your inbox for your welcome offer — or explore the range whenever you're ready.</p>
</div>`.trim();

  const css = `
.aml-nz-popup{font-family:Arial,Helvetica,sans-serif;color:#111;text-align:left;padding:8px 4px 0}
.aml-nz-popup__title{margin:0 0 14px;font-size:22px;line-height:1.2;font-weight:800;letter-spacing:0.02em;text-transform:uppercase;color:#111}
.aml-nz-popup__body{margin:0 0 18px;font-size:14px;line-height:1.5;color:#222}
.aml-nz-popup__label{display:block;margin:0 0 6px;font-size:13px;font-weight:600;color:#111}
.aml-nz-popup__input,.aml-nz-popup__select{display:block;width:100%;box-sizing:border-box;height:44px;margin:0 0 14px;padding:0 12px;border:1px solid #cfcfcf;border-radius:2px;background:#fff;font-size:14px;color:#111}
.aml-nz-popup__select{appearance:auto}
.aml-nz-popup__submit{display:block;width:100%;height:48px;margin:6px 0 14px;border:0;background:#111;color:#fff;font-size:13px;font-weight:700;letter-spacing:0.06em;cursor:pointer}
.aml-nz-popup__fine{margin:0;font-size:11px;line-height:1.45;color:#666;text-align:center}
.aml-nz-popup--success{text-align:center;padding:28px 8px}
.aml-nz-popup--success .aml-nz-popup__title{text-transform:none;letter-spacing:0;font-size:28px}
.aml-nz-popup--success .aml-nz-popup__body{margin:0;font-size:15px}
@media (max-width:720px){
  .aml-nz-popup__title{font-size:20px}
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
      background: "#F5F0E8",
      width: 860,
      textColor: "#111111",
      headingColor: "#111111",
      buttonBackground: "#111111",
      buttonColor: "#FFFFFF",
      buttonRadius: 0,
      fontFamily: "Arial, Helvetica, sans-serif",
    },
    targeting: {
      delay_ms: 2500,
      cooldown_days: 14,
      hide_when_logged_in: false,
      hide_after_submit: true,
      trigger_match: "any" as const,
      triggers: ["time" as const],
      devices: ["desktop" as const, "mobile" as const],
      close_button_devices: ["desktop" as const, "mobile" as const],
      dismiss_on_outside_devices: ["desktop" as const, "mobile" as const],
    },
    steps: [
      {
        id: "step_opt_in_nz",
        kind: "opt_in" as const,
        blocks: [],
      },
      {
        id: "step_success_nz",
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
        id: "step_already_nz",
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

async function assertNzOnly(storeId: string) {
  if (storeId !== NZ) {
    throw new Error(`Refusing non-NZ store_id=${storeId}`);
  }
  if (storeId.startsWith(MATCHA_GUARD) || storeId === AU) {
    throw new Error(`Isolation guard tripped for store_id=${storeId}`);
  }
}

async function publishNzPopup() {
  await assertNzOnly(NZ);
  const service = getMessagingService();
  const pool = getPool();

  const existing = await pool.query(
    `SELECT id, status, store_id, name
     FROM signup_form
     WHERE store_id = $1 AND deleted_at IS NULL AND name = $2
     ORDER BY updated_at DESC
     LIMIT 1`,
    [NZ, FORM_NAME],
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
      JSON.stringify({ action: "updated_published", formId, storeId: NZ }),
    );
  } else {
    const id = createId("form");
    const [created] = await service.createSignupForms([
      {
        id,
        store_id: NZ,
        name: FORM_NAME,
        type: "popup",
        status: "published",
        document,
      },
    ]);
    formId = String(created.id);
    console.log(
      JSON.stringify({ action: "created_published", formId, storeId: NZ }),
    );
  }

  const active = await service.getActiveOverlaySignupForm(NZ);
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
  const formId = await publishNzPopup();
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
