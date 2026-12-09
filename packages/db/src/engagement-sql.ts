import { sql } from "drizzle-orm";

/**
 * SQL predicate (on an email_event alias) that is true for every row EXCEPT
 * machine-generated opens/clicks, so reports count people, not robots:
 * - flagged at ingest (security scanner UA, mailbox prefetch);
 * - opens/clicks logged within 10s of the send: mailbox providers (mostly
 *   Gmail) fetch the pixel and scan links on receipt, before anyone could
 *   have read the email;
 * - clicks on an email that saw a burst of 3+ clicks within 5s: a link
 *   scanner following every link (people don't click three links that fast);
 * - legacy "click implied open" rows (clicks already count as opens).
 * Apple Mail Privacy Protection opens stay counted, matching Klaviyo.
 */
export function humanEngagementSql(alias: string) {
  const e = sql.raw(alias);
  return sql`(
    ${e}.event_type::text not in ('opened', 'clicked')
    or not (
      coalesce(${e}.metadata->>'machine', '') in ('security_scanner', 'prefetch')
      or coalesce(${e}.metadata->>'source', '') = 'click_implied_open'
      or (
        ${e}.message_id is not null
        and exists (
          select 1 from email_event ms
          where ms.message_id = ${e}.message_id
            and ms.event_type = 'sent'
            and ms.deleted_at is null
            and ${e}.created_at < ms.created_at + interval '10 seconds'
        )
      )
      or (
        ${e}.event_type::text = 'clicked'
        and ${e}.message_id is not null
        and exists (
          select 1 from email_event b1
          where b1.message_id = ${e}.message_id
            and b1.event_type = 'clicked'
            and b1.deleted_at is null
            and (
              select count(*) from email_event b2
              where b2.message_id = b1.message_id
                and b2.event_type = 'clicked'
                and b2.deleted_at is null
                and b2.created_at >= b1.created_at
                and b2.created_at <= b1.created_at + interval '5 seconds'
            ) >= 3
        )
      )
    )
  )`;
}
