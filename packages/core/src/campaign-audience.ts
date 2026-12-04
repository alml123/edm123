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

/**
 * Resolve the audience filter used at campaign send time.
 *
 * Prefer the frozen revision audience (snake or camel), then the campaign
 * subscriber_filter. Fail closed when the campaign declared include
 * constraints that are missing from the resolved filter — the production
 * incident where `audienceDefinition` was dropped by snake_case aliases.
 */
export function resolveCampaignSendAudience(input: {
  campaign?: AnyRecord | null;
  revision?: AnyRecord | null;
}): CampaignFilter | null {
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
    !campaignAudienceHasIncludes(resolved)
  ) {
    throw new Error(
      "Campaign audience include filter missing on send revision",
    );
  }

  return resolved;
}

/**
 * Fail closed when an include filter somehow resolves to the entire
 * subscribed store (alias/filter-drop regression).
 */
export function assertAudienceFilterNarrowed(input: {
  filter: CampaignFilter | null;
  matchedCount: number;
  subscribedCount: number;
  campaignId?: string;
}): void {
  if (!campaignAudienceHasIncludes(input.filter)) {
    return;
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
