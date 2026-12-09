import {
  computeAlertCandidates,
  getPool,
  listAdminEmails,
  markAlertsNotified,
  storeDeliveryCredentials,
  syncOpsAlerts,
  type OpsAlertRow,
} from "@ermes/db";
import type { Logger } from "pino";
import { Resend } from "resend";

/**
 * Evaluate health alerts and email the admins about new (or still-open after
 * 12h) warning/critical alerts. Alert mail bypasses the send pause and caps on
 * purpose: it goes only to this installation's own admins.
 */
export async function runOpsAlertCheck(logger: Logger) {
  const candidates = await computeAlertCandidates();
  const due = await syncOpsAlerts(candidates);
  if (candidates.length)
    logger.warn({ alerts: candidates.map((c) => c.key) }, "ops alerts open");
  if (!due.length) return;
  try {
    const sent = await sendAlertEmail(due);
    if (sent) await markAlertsNotified(due.map((alert) => alert.key));
  } catch (error) {
    logger.error({ err: error }, "ops alert email failed");
  }
}

async function alertSender() {
  const { rows } = await getPool().query(
    "SELECT id FROM ermes_store WHERE delivery_enabled=true ORDER BY created_at ASC, id ASC",
  );
  for (const row of rows as { id: string }[]) {
    try {
      return await storeDeliveryCredentials(row.id);
    } catch {
      // try the next store
    }
  }
  return null;
}

export function renderAlertEmail(alerts: OpsAlertRow[], appUrl: string) {
  const critical = alerts.some((alert) => alert.severity === "critical");
  const subject = `[Ermes] ${critical ? "严重告警" : "告警"} · ${alerts.length} · ${alerts[0].title}`;
  const items = alerts
    .map(
      (alert) =>
        `<li style="margin:0 0 12px"><strong>${escapeHtml(alert.severity.toUpperCase())} · ${escapeHtml(alert.title)}</strong><br>${escapeHtml(alert.detail ?? "")}<br><span style="color:#888;font-size:12px">since ${escapeHtml(new Date(alert.first_seen_at).toISOString())}</span></li>`,
    )
    .join("");
  const link = appUrl ? `${appUrl}/messaging/health` : "";
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;color:#111;max-width:560px">
<p>Ermes 系统健康检查发现 ${alerts.length} 个需要关注的问题 / ${alerts.length} issue(s) need attention:</p>
<ul style="padding-left:18px">${items}</ul>
${link ? `<p><a href="${escapeHtml(link)}">打开系统健康页 / Open health page</a> — 可在那里一键暂停发送 / pause sending there.</p>` : ""}
<p style="color:#888;font-size:12px">Open alerts are re-sent every 12 hours until resolved.</p></div>`;
  const text = `${alerts.map((a) => `${a.severity.toUpperCase()} ${a.title}: ${a.detail ?? ""}`).join("\n")}\n${link}`;
  return { html, subject, text };
}

async function sendAlertEmail(alerts: OpsAlertRow[]): Promise<boolean> {
  const configured = (process.env.OPS_ALERT_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const to = configured.length ? configured : await listAdminEmails();
  if (!to.length) return false;
  const sender = await alertSender();
  if (!sender) return false;
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const { html, subject, text } = renderAlertEmail(alerts, appUrl);
  const result = await new Resend(sender.apiKey).emails.send({
    from: `Ermes Alerts <${sender.senderEmail}>`,
    html,
    subject,
    text,
    to,
  });
  if (result.error) throw new Error(result.error.message);
  return true;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
