import type { CampaignFilter } from "./flow-types.js";

type AnyRecord = Record<string, unknown>;

function asFilter(value: unknown): CampaignFilter | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as CampaignFilter;
}

function nonEmptyKeys(filter: CampaignFilter | null): boolean {
  return Boolean(filter && Object.keys(filter).length > 0);
}

/** Explicit, auditable "send to all subscribed in store" choice. */
export function isExplicitAllAudience(
  filter: CampaignFilter | null | undefined,
): boolean {
  return Boolean(filter && filter.audience_mode === "all");
}

/** True when the filter declares an include constraint (list/segment/tag). */
export function campaignAudienceHasIncludes(
  filter: CampaignFilter | null | undefined,
): boolean {
  if (!filter) return false;
  return Boolean(
    (filter.list_ids?.length ?? 0) > 0 ||
      (filter.segment_ids?.length ?? 0) > 0 ||
      (filter.tags?.length ?? 0) > 0,
  );
}

export function campaignAudienceHasExcludes(
  filter: CampaignFilter | null | undefined,
): boolean {
  if (!filter) return false;
  return Boolean(
    (filter.exclude_list_ids?.length ?? 0) > 0 ||
      (filter.exclude_segment_ids?.length ?? 0) > 0 ||
      (filter.exclude_tags?.length ?? 0) > 0,
  );
}

/**
 * A sendable audience is either an explicit all-store selection, or a
 * narrowed filter with at least one include constraint.
 * Exclude-only / empty / missing filters are not sendable.
 */
export function isSendableCampaignAudience(
  filter: CampaignFilter | null | undefined,
): boolean {
  if (!filter) return false;
  if (isExplicitAllAudience(filter)) return true;
  return campaignAudienceHasIncludes(filter);
}

/**
 * Resolve the audience filter used at campaign send time.
 *
 * Prefer the frozen revision audience (snake or camel), then the campaign
 * subscriber_filter. Fail closed when:
 * - include constraints declared on the campaign are missing from resolve
 * - the resolved filter is missing / empty / exclude-only (would formerly
 *   expand to the whole subscribed store)
 */
export function resolveCampaignSendAudience(input: {
  campaign?: AnyRecord | null;
  revision?: AnyRecord | null;
}): CampaignFilter {
  const revision = input.revision ?? {};
  const campaign = input.campaign ?? {};

  const revisionAudience = asFilter(
    revision.audience_definition ?? revision.audienceDefinition,
  );
  const campaignAudience = asFilter(
    campaign.subscriber_filter ?? campaign.subscriberFilter,
  );

  const resolved = nonEmptyKeys(revisionAudience)
    ? revisionAudience
    : nonEmptyKeys(campaignAudience)
      ? campaignAudience
      : (revisionAudience ?? campaignAudience ?? null);

  if (
    campaignAudienceHasIncludes(campaignAudience) &&
    !campaignAudienceHasIncludes(resolved) &&
    !isExplicitAllAudience(resolved)
  ) {
    throw new Error(
      "Campaign audience include filter missing on send revision",
    );
  }

  if (!isSendableCampaignAudience(resolved)) {
    throw new Error(
      "Campaign audience is missing, empty, or not an explicit all-store selection",
    );
  }

  return resolved as CampaignFilter;
}

/**
 * Fail closed when an include filter somehow resolves to the entire
 * subscribed store (alias/filter-drop regression).
 * Explicit all-store selections are allowed and audited via audience_mode.
 */
export function assertAudienceFilterNarrowed(input: {
  filter: CampaignFilter | null;
  matchedCount: number;
  subscribedCount: number;
  campaignId?: string;
}): void {
  if (isExplicitAllAudience(input.filter)) {
    return;
  }
  if (!campaignAudienceHasIncludes(input.filter)) {
    throw new Error(
      `${input.campaignId ? `Campaign ${input.campaignId} ` : ""}audience filter is not an include constraint or explicit all-store selection`,
    );
  }
  if (input.subscribedCount <= 0) {
    return;
  }
  if (input.matchedCount < input.subscribedCount) {
    return;
  }
  const label = input.campaignId ? `Campaign ${input.campaignId} ` : "";
  throw new Error(
    `${label}audience filter did not narrow recipients (${input.matchedCount}/${input.subscribedCount})`,
  );
}
