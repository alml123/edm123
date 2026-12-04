import assert from "node:assert/strict";
import test from "node:test";

import {
  AudienceConfigError,
  assertAudienceFilterNarrowed,
  assertTestEmailAllowed,
  campaignAudienceHasExcludes,
  campaignAudienceHasIncludes,
  getSuppressionDecision,
  isAudienceConfigError,
  isExplicitAllAudience,
  isSendableCampaignAudience,
  isTestEmailAllowed,
  parseTestEmailAllowlist,
  resolveCampaignSendAudience,
} from "../packages/core/dist/index.js";

test("campaignAudienceHasIncludes detects list/segment/tag includes", () => {
  assert.equal(campaignAudienceHasIncludes(null), false);
  assert.equal(campaignAudienceHasIncludes({}), false);
  assert.equal(campaignAudienceHasIncludes({ exclude_list_ids: ["x"] }), false);
  assert.equal(campaignAudienceHasIncludes({ list_ids: ["emlist_1"] }), true);
  assert.equal(campaignAudienceHasIncludes({ segment_ids: ["emseg_1"] }), true);
  assert.equal(campaignAudienceHasIncludes({ tags: ["vip"] }), true);
});

test("explicit all-store audience is auditable and sendable", () => {
  assert.equal(isExplicitAllAudience({ audience_mode: "all" }), true);
  assert.equal(isSendableCampaignAudience({ audience_mode: "all" }), true);
  assert.equal(
    isSendableCampaignAudience({
      audience_mode: "all",
      exclude_list_ids: ["emlist_1"],
    }),
    true,
  );
  assert.equal(
    isSendableCampaignAudience({
      audience_mode: "all",
      list_ids: ["emlist_1"],
    }),
    false,
  );
  assert.equal(isSendableCampaignAudience(null), false);
  assert.equal(isSendableCampaignAudience({}), false);
  assert.equal(isSendableCampaignAudience({ exclude_tags: ["x"] }), false);
});

test("resolveCampaignSendAudience prefers snake_case revision audience", () => {
  const filter = resolveCampaignSendAudience({
    campaign: { subscriber_filter: { list_ids: ["campaign"] } },
    revision: { audience_definition: { list_ids: ["revision"] } },
  });
  assert.deepEqual(filter, { list_ids: ["revision"] });
});

test("resolveCampaignSendAudience fails closed on missing/empty/exclude-only", () => {
  assert.throws(
    () => resolveCampaignSendAudience({ campaign: {}, revision: {} }),
    AudienceConfigError,
  );
  assert.throws(
    () =>
      resolveCampaignSendAudience({
        campaign: { subscriber_filter: { exclude_list_ids: ["x"] } },
        revision: {},
      }),
    /exclude-only|missing, empty/,
  );
});

test("resolveCampaignSendAudience blocks all+include conflict", () => {
  assert.throws(
    () =>
      resolveCampaignSendAudience({
        campaign: {
          subscriber_filter: {
            audience_mode: "all",
            list_ids: ["emlist_1"],
          },
        },
        revision: {},
      }),
    /cannot be combined with include/,
  );
});

test("assertAudienceFilterNarrowed enforces all+exclude narrowing", () => {
  assert.throws(
    () =>
      assertAudienceFilterNarrowed({
        filter: { audience_mode: "all", exclude_list_ids: ["emlist_1"] },
        matchedCount: 100,
        subscribedCount: 100,
      }),
    /excludes did not narrow/,
  );
  assert.doesNotThrow(() =>
    assertAudienceFilterNarrowed({
      filter: { audience_mode: "all", exclude_list_ids: ["emlist_1"] },
      matchedCount: 99,
      subscribedCount: 100,
    }),
  );
  assert.doesNotThrow(() =>
    assertAudienceFilterNarrowed({
      filter: { audience_mode: "all" },
      matchedCount: 100,
      subscribedCount: 100,
    }),
  );
  assert.ok(isAudienceConfigError(new AudienceConfigError("x")));
});

test("marketing suppression applies unsubscribe complaint bounce regardless of audience", () => {
  assert.equal(
    getSuppressionDecision({
      activeReasons: ["unsubscribe"],
      messageKind: "marketing",
      subscriberSubscribed: true,
    }).allowed,
    false,
  );
  assert.equal(
    getSuppressionDecision({
      activeReasons: ["complaint"],
      messageKind: "marketing",
    }).allowed,
    false,
  );
  assert.equal(
    getSuppressionDecision({
      activeReasons: [],
      messageKind: "marketing",
      subscriberSubscribed: false,
    }).allowed,
    false,
  );
  assert.equal(
    getSuppressionDecision({
      activeReasons: [],
      messageKind: "marketing",
      subscriberEmailStatus: "complained",
    }).allowed,
    false,
  );
  assert.equal(
    getSuppressionDecision({
      activeReasons: [],
      messageKind: "marketing",
      subscriberSubscribed: true,
    }).allowed,
    true,
  );
  // transactional still blocked by hard complaints
  assert.equal(
    getSuppressionDecision({
      activeReasons: ["complaint"],
      messageKind: "transactional",
    }).allowed,
    false,
  );
});

test("test email allowlist is exact-only and fail-closed", () => {
  assert.deepEqual(parseTestEmailAllowlist("*@resend.dev,delivered@resend.dev"), [
    "delivered@resend.dev",
  ]);
  assert.equal(isTestEmailAllowed("a@b.com", []), false);
  assert.equal(
    isTestEmailAllowed("delivered@resend.dev", ["delivered@resend.dev"]),
    true,
  );
  assert.equal(
    isTestEmailAllowed("delivered+p0@resend.dev", ["delivered@resend.dev"]),
    false,
  );
  assert.equal(
    isTestEmailAllowed("delivered+p0@resend.dev", ["*@resend.dev"]),
    false,
  );
  assert.throws(() => assertTestEmailAllowed("real@customer.com", []), /not configured/);
  assert.throws(
    () =>
      assertTestEmailAllowed("real@customer.com", ["delivered@resend.dev"]),
    /not on the controlled allowlist/,
  );
  assert.ok(campaignAudienceHasExcludes({ exclude_tags: ["x"] }));
});
