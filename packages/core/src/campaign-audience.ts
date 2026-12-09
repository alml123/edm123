import type { CampaignFilter } from "./flow-types.js";

type AnyRecord = Record<string, unknown>;

/** Misconfigured audience — must fail the send, never count as success. */
export class AudienceConfigError extends Error {
  readonly code = "audience_config_error" as const;

  constructor(message: string) {
    super(message);
    this.name = "AudienceConfigError";
  }
}

export function isAudienceConfigError(
  error: unknown,
): error is AudienceConfigError {
  return (
    error instanceof AudienceConfigError ||
    (Boolean(error) &&
      typeof error === "object" &&
      (error as { code?: string }).code === "audience_config_error")
  );
}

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
  if (isExplicitAllAudience(filter)) {
    if (campaignAudienceHasIncludes(filter)) {
      return false;
    }
    return true;
  }
  return campaignAudienceHasIncludes(filter);
}

/**
 * Resolve the audience filter used at campaign send time.
 *
 * Prefer the frozen revision audience (snake or camel), then the campaign
 * subscriber_filter. Fail closed on missing/empty/exclude-only/conflicting
 * all+include combinations (AudienceConfigError).
 *
 * Legitimate zero-match (valid includes that resolve to nobody) is NOT an
 * error here — the filter engine returns an empty set later.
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
    throw new AudienceConfigError(
      "Campaign audience include filter missing on send revision",
    );
  }

  if (
    resolved &&
    isExplicitAllAudience(resolved) &&
    campaignAudienceHasIncludes(resolved)
  ) {
    throw new AudienceConfigError(
      "audience_mode=all cannot be combined with include list/segment/tag constraints",
    );
  }

  if (!isSendableCampaignAudience(resolved)) {
    throw new AudienceConfigError(
      "Campaign audience is missing, empty, exclude-only, or not an explicit all-store selection",
    );
  }

  return resolved as CampaignFilter;
}

/**
 * Fail closed when an include filter somehow resolves to the entire
 * subscribed store (alias/filter-drop regression), or when all+exclude
 * fails to remove anyone.
 */
export function assertAudienceFilterNarrowed(input: {
  filter: CampaignFilter | null;
  matchedCount: number;
  subscribedCount: number;
  campaignId?: string;
}): void {
  const label = input.campaignId ? `Campaign ${input.campaignId} ` : "";

  if (isExplicitAllAudience(input.filter)) {
    if (
      campaignAudienceHasExcludes(input.filter) &&
      input.subscribedCount > 0 &&
      input.matchedCount >= input.subscribedCount
    ) {
      throw new AudienceConfigError(
        `${label}all-store audience excludes did not narrow recipients (${input.matchedCount}/${input.subscribedCount})`,
      );
    }
    return;
  }

  if (!campaignAudienceHasIncludes(input.filter)) {
    throw new AudienceConfigError(
      `${label}audience filter is not an include constraint or explicit all-store selection`,
    );
  }
  if (input.subscribedCount <= 0) {
    return;
  }
  if (input.matchedCount < input.subscribedCount) {
    return;
  }
  throw new AudienceConfigError(
    `${label}audience filter did not narrow recipients (${input.matchedCount}/${input.subscribedCount})`,
  );
}

/**
 * Safety net: the largest audience a confirmed campaign may still fan out to.
 * Allows natural list growth between confirmation and send time (20% or 100
 * people, whichever is larger); anything bigger aborts the send.
 */
export function maxAllowedAudience(confirmed: number): number {
  return Math.max(Math.ceil(confirmed * 1.2), confirmed + 100);
}
