/**
 * Monthly list hygiene: keep each store's sending list clean so bounce rate
 * stays under 2% and sender reputation is protected.
 *
 * Never deletes anything. A cleaned address gets an active `manual`
 * suppression in THAT store only (source `list-hygiene:<rule>`), which every
 * send path already honours. Clearing the suppression in the admin restores
 * the address, and an address whose hygiene suppression was cleared by a
 * person is never re-suppressed by this job. An order or a fresh signup in
 * the same store lifts an engagement-based (never_engaged / dormant)
 * suppression automatically, so a returning buyer gets their emails.
 *
 * Rules (per store, hard isolation: only this store's emails/events count):
 * - invalid:         address fails basic syntax.
 * - typo_domain:     well-known misspelt mailbox domains (gmial.com, ...);
 *                    these are frequently spam traps.
 * - dead_domain:     domain has no MX and no A/AAAA record (DNS says it
 *                    does not exist). Transient DNS errors never count.
 * - never_engaged:   >= 6 delivered emails from this store, first one at
 *                    least 90 days ago, not one human open/click.
 * - dormant:         last human open/click more than 365 days ago and
 *                    >= 6 delivered emails since.
 * Buyers are protected: nobody who ordered in the last 365 days is ever
 * cleaned by the engagement rules (they still are for invalid/dead domain).
 *
 * Safety: if one rule would clean more than 25% of a store's subscribed
 * list, that rule is skipped for the run (reported as `blocked`).
 */
import { Resolver } from "node:dns/promises";

import { sql } from "drizzle-orm";

import { getDb, getPool } from "./client.js";
import { humanEngagementSql } from "./engagement-sql.js";

export type ListHygieneRule =
  "invalid" | "typo_domain" | "dead_domain" | "never_engaged" | "dormant";

export const LIST_HYGIENE_RULES: ListHygieneRule[] = [
  "invalid",
  "typo_domain",
  "dead_domain",
  "never_engaged",
  "dormant",
];

export const LIST_HYGIENE_SETTINGS = {
  minDelivered: 6,
  neverEngagedAfterDays: 90,
  dormantAfterDays: 365,
  buyerProtectionDays: 365,
  maxSharePerRule: 0.25,
} as const;

const RUNS_KEY = "list_hygiene_runs";

const TYPO_DOMAINS = new Set([
  "gmial.com",
  "gmai.com",
  "gmal.com",
  "gmaill.com",
  "gamil.com",
  "gnail.com",
  "gmail.co",
  "gmail.con",
  "gmail.cm",
  "gmail.om",
  "gmailcom",
  "hotmial.com",
  "hotmal.com",
  "hotmai.com",
  "hotmail.co",
  "hotmail.con",
  "yaho.com",
  "yahooo.com",
  "yahoo.con",
  "outlok.com",
  "outllook.com",
  "outlook.con",
  "iclould.com",
  "icloud.co",
  "icoud.com",
  "xtra.co",
  "xtra.conz",
  "xtra.co.n",
  "xtr.co.nz",
]);

/** Domains that certainly accept mail: no DNS lookup needed. */
const KNOWN_GOOD_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.co.nz",
  "hotmail.co.uk",
  "outlook.com",
  "live.com",
  "live.com.au",
  "msn.com",
  "yahoo.com",
  "yahoo.co.nz",
  "yahoo.com.au",
  "icloud.com",
  "me.com",
  "mac.com",
  "xtra.co.nz",
  "bigpond.com",
  "bigpond.net.au",
  "optusnet.com.au",
  "proton.me",
  "protonmail.com",
]);

const BASIC_EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

interface CandidateRow {
  email: string;
  last_order_at: string | null;
  delivered: number;
  first_delivered_at: string | null;
  last_engaged_at: string | null;
  delivered_since_engaged: number;
}

export interface ListHygieneStoreResult {
  store_id: string;
  ran_at: string;
  applied: boolean;
  subscribed: number;
  checked: number;
  /** Addresses newly cleaned (or that would be, for a preview) per rule. */
  counts: Record<ListHygieneRule, number>;
  /** Rules skipped this run because they exceeded the safety share. */
  blocked: ListHygieneRule[];
  /** Domains DNS could not answer for (not cleaned, retried next run). */
  dns_unknown_domains: number;
  total: number;
  samples: Partial<Record<ListHygieneRule, string[]>>;
  /** 30-day bounce rate of this store before the run (for the report). */
  bounce_rate_30d: number | null;
  sent_30d: number;
  bounced_30d: number;
}

export type DomainVerdict = "ok" | "dead" | "unknown";

export async function checkDomain(
  domain: string,
  resolver: Pick<
    Resolver,
    "resolveMx" | "resolve4" | "resolve6"
  > = makeResolver(),
): Promise<DomainVerdict> {
  if (KNOWN_GOOD_DOMAINS.has(domain)) return "ok";
  const missing = (error: unknown) => {
    const code = (error as { code?: string })?.code;
    return code === "ENOTFOUND" || code === "ENODATA";
  };
  try {
    const mx = await resolver.resolveMx(domain);
    // RFC 7505 null MX: the domain explicitly accepts no mail.
    if (mx.length === 1 && (mx[0]?.exchange ?? "") === "") return "dead";
    if (mx.length > 0) return "ok";
  } catch (error) {
    if (!missing(error)) return "unknown";
  }
  // No MX: mail falls back to the A/AAAA record.
  for (const lookup of [
    () => resolver.resolve4(domain),
    () => resolver.resolve6(domain),
  ]) {
    try {
      const records = await lookup();
      if (records.length > 0) return "ok";
    } catch (error) {
      if (!missing(error)) return "unknown";
    }
  }
  return "dead";
}

function makeResolver() {
  return new Resolver({ timeout: 4000, tries: 2 });
}

async function checkDomains(
  domains: string[],
  check?: (domain: string) => Promise<DomainVerdict>,
) {
  const verdicts = new Map<string, DomainVerdict>();
  const resolver = makeResolver();
  const queue = [...domains];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let domain = queue.shift(); domain; domain = queue.shift()) {
        verdicts.set(
          domain,
          await (check ? check(domain) : checkDomain(domain, resolver)),
        );
      }
    }),
  );
  return verdicts;
}

/**
 * Classify one subscriber. Pure, so the rules are unit-testable.
 * Returns the first rule that matches, or null to keep the address.
 */
export function classifySubscriber(
  row: CandidateRow,
  domainVerdict: DomainVerdict | undefined,
  now: Date,
): ListHygieneRule | null {
  const email = row.email.trim().toLowerCase();
  if (!BASIC_EMAIL.test(email)) return "invalid";
  const domain = email.split("@")[1] ?? "";
  if (TYPO_DOMAINS.has(domain)) return "typo_domain";
  if (domainVerdict === "dead") return "dead_domain";

  const day = 86_400_000;
  const lastOrder = row.last_order_at ? Date.parse(row.last_order_at) : NaN;
  if (
    Number.isFinite(lastOrder) &&
    now.getTime() - lastOrder < LIST_HYGIENE_SETTINGS.buyerProtectionDays * day
  ) {
    return null;
  }
  const { minDelivered } = LIST_HYGIENE_SETTINGS;
  if (!row.last_engaged_at) {
    const first = row.first_delivered_at
      ? Date.parse(row.first_delivered_at)
      : NaN;
    if (
      Number(row.delivered) >= minDelivered &&
      Number.isFinite(first) &&
      now.getTime() - first >= LIST_HYGIENE_SETTINGS.neverEngagedAfterDays * day
    ) {
      return "never_engaged";
    }
    return null;
  }
  const lastEngaged = Date.parse(row.last_engaged_at);
  if (
    now.getTime() - lastEngaged >
      LIST_HYGIENE_SETTINGS.dormantAfterDays * day &&
    Number(row.delivered_since_engaged) >= minDelivered
  ) {
    return "dormant";
  }
  return null;
}

async function loadCandidates(storeId: string) {
  // Only this store's flow/campaign emails count (hard store isolation).
  const result = await getDb().execute(sql`
    with ev as (
      select lower(e.subscriber_email) as email, e.event_type::text as t, e.created_at
      from email_event e
      where e.deleted_at is null
        and e.event_type::text in ('delivered', 'opened', 'clicked')
        and ${humanEngagementSql("e")}
        and (
          exists (
            select 1 from email_flow_run r
            join email_flow f on f.id = r.flow_id
            where r.id = e.flow_run_id and f.store_id = ${storeId}
          )
          or exists (
            select 1 from email_campaign c
            where c.store_id = ${storeId}
              and (c.id = e.campaign_id or c.id = e.metadata->>'campaign_id')
          )
        )
    ),
    stats as (
      select email,
        count(*) filter (where t = 'delivered')::int as delivered,
        min(created_at) filter (where t = 'delivered') as first_delivered_at,
        max(created_at) filter (where t in ('opened', 'clicked')) as last_engaged_at
      from ev group by email
    )
    select
      s.email,
      s.properties->>'last_order_at' as last_order_at,
      coalesce(st.delivered, 0) as delivered,
      st.first_delivered_at,
      st.last_engaged_at,
      coalesce((
        select count(*)::int from ev
        where ev.email = lower(s.email) and ev.t = 'delivered'
          and ev.created_at > st.last_engaged_at
      ), 0) as delivered_since_engaged
    from email_subscriber s
    left join stats st on st.email = lower(s.email)
    where s.store_id = ${storeId}
      and s.deleted_at is null
      and s.subscribed = true
      -- already suppressed here, or a person restored it: leave it alone
      and not exists (
        select 1 from message_suppression m
        where m.store_id = ${storeId}
          and m.email = lower(s.email)
          and (m.active or m.source like 'list-hygiene:%')
      )
  `);
  return (result as unknown as { rows: CandidateRow[] }).rows;
}

async function storeBounceStats(storeId: string) {
  const result = await getDb().execute(sql`
    select
      count(*) filter (where e.event_type = 'sent')::int as sent,
      count(*) filter (where e.event_type = 'bounced')::int as bounced
    from email_event e
    where e.deleted_at is null
      and e.created_at > now() - interval '30 days'
      and e.event_type in ('sent', 'bounced')
      and (
        exists (
          select 1 from email_flow_run r
          join email_flow f on f.id = r.flow_id
          where r.id = e.flow_run_id and f.store_id = ${storeId}
        )
        or exists (
          select 1 from email_campaign c
          where c.store_id = ${storeId}
            and (c.id = e.campaign_id or c.id = e.metadata->>'campaign_id')
        )
      )
  `);
  const row = (
    result as unknown as {
      rows: Array<{ sent: number; bounced: number }>;
    }
  ).rows[0];
  const sent = Number(row?.sent ?? 0);
  const bounced = Number(row?.bounced ?? 0);
  return {
    sent_30d: sent,
    bounced_30d: bounced,
    bounce_rate_30d:
      sent > 0 ? Math.round((bounced / sent) * 10000) / 100 : null,
  };
}

async function subscribedCount(storeId: string) {
  const { rows } = await getPool().query(
    `select count(*)::int as n from email_subscriber
     where store_id=$1 and deleted_at is null and subscribed = true`,
    [storeId],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Run (or preview, with apply=false) list hygiene for one store.
 */
export async function runListHygiene(input: {
  storeId: string;
  apply: boolean;
  now?: Date;
  /** Test hook: replaces the DNS lookup. */
  checkDomain?: (domain: string) => Promise<DomainVerdict>;
}): Promise<ListHygieneStoreResult> {
  const { storeId, apply } = input;
  if (!storeId) throw new Error("store_id is required for list hygiene");
  const now = input.now ?? new Date();
  const [rows, subscribed, bounce] = await Promise.all([
    loadCandidates(storeId),
    subscribedCount(storeId),
    storeBounceStats(storeId),
  ]);

  const domains = new Set<string>();
  for (const row of rows) {
    const email = row.email.trim().toLowerCase();
    if (!BASIC_EMAIL.test(email)) continue;
    const domain = email.split("@")[1] ?? "";
    if (!TYPO_DOMAINS.has(domain)) domains.add(domain);
  }
  const verdicts = await checkDomains([...domains], input.checkDomain);

  const byRule = new Map<ListHygieneRule, string[]>(
    LIST_HYGIENE_RULES.map((rule) => [rule, []]),
  );
  for (const row of rows) {
    const domain = row.email.trim().toLowerCase().split("@")[1] ?? "";
    const rule = classifySubscriber(row, verdicts.get(domain), now);
    if (rule) byRule.get(rule)!.push(row.email.trim().toLowerCase());
  }

  const blocked: ListHygieneRule[] = [];
  const limit = Math.max(
    20,
    Math.floor(subscribed * LIST_HYGIENE_SETTINGS.maxSharePerRule),
  );
  for (const [rule, emails] of byRule) {
    if (emails.length > limit) blocked.push(rule);
  }

  if (apply) {
    for (const [rule, emails] of byRule) {
      if (blocked.includes(rule)) continue;
      for (let i = 0; i < emails.length; i += 500) {
        const chunk = emails.slice(i, i + 500);
        await getPool().query(
          `insert into message_suppression (email, reason, source, store_id, active)
           select unnest($1::text[]), 'manual', $2, $3, true
           on conflict (store_id, email, channel, reason) do update
             set active = true, source = excluded.source
             where message_suppression.source like 'list-hygiene-released:%'`,
          [chunk, `list-hygiene:${rule}`, storeId],
        );
      }
    }
  }

  const counts = Object.fromEntries(
    LIST_HYGIENE_RULES.map((rule) => [rule, byRule.get(rule)!.length]),
  ) as Record<ListHygieneRule, number>;
  const samples = Object.fromEntries(
    LIST_HYGIENE_RULES.filter((rule) => counts[rule] > 0).map((rule) => [
      rule,
      byRule.get(rule)!.slice(0, 15),
    ]),
  );
  const result: ListHygieneStoreResult = {
    store_id: storeId,
    ran_at: now.toISOString(),
    applied: apply,
    subscribed,
    checked: rows.length,
    counts,
    blocked,
    dns_unknown_domains: [...verdicts.values()].filter((v) => v === "unknown")
      .length,
    total: LIST_HYGIENE_RULES.filter((rule) => !blocked.includes(rule)).reduce(
      (sum, rule) => sum + counts[rule],
      0,
    ),
    samples,
    ...bounce,
  };
  if (apply) await saveRun(result);
  return result;
}

async function saveRun(run: ListHygieneStoreResult) {
  const { samples: _samples, ...summary } = run;
  await getPool().query(
    `insert into runtime_setting(key, value) values ($1, $2::jsonb)
     on conflict (key) do update
       set value = coalesce(runtime_setting.value, '{}'::jsonb) || $2::jsonb,
           updated_at = now()`,
    [RUNS_KEY, JSON.stringify({ [run.store_id]: summary })],
  );
}

/** Last applied run per store, for the admin/health view. */
export async function getListHygieneRuns() {
  const { rows } = await getPool().query(
    "select value from runtime_setting where key=$1",
    [RUNS_KEY],
  );
  return (rows[0]?.value ?? {}) as Record<
    string,
    Omit<ListHygieneStoreResult, "samples">
  >;
}

/** Count of addresses this job has cleaned and are still suppressed. */
export async function listHygieneSuppressedCount(storeId: string) {
  const { rows } = await getPool().query(
    `select source, count(*)::int as n from message_suppression
     where store_id=$1 and active and source like 'list-hygiene:%'
     group by source`,
    [storeId],
  );
  return Object.fromEntries(
    rows.map((r: { source: string; n: number }) => [
      r.source.replace("list-hygiene:", ""),
      Number(r.n),
    ]),
  );
}

/**
 * A new order or signup proves the address is alive and wanted: lift this
 * store's engagement-based hygiene suppression (never dead/invalid ones).
 * The row is kept (source renamed) so a later run can re-evaluate it.
 */
export async function releaseListHygieneSuppression(
  storeId: string,
  email: string,
) {
  if (!storeId || !email) return 0;
  const { rowCount } = await getPool().query(
    `update message_suppression
     set active = false,
         source = replace(source, 'list-hygiene:', 'list-hygiene-released:')
     where store_id = $1 and email = $2 and active
       and reason = 'manual'
       and source in ('list-hygiene:never_engaged', 'list-hygiene:dormant')`,
    [storeId, email.trim().toLowerCase()],
  );
  return rowCount ?? 0;
}
