import assert from "node:assert/strict";
import test from "node:test";

import {
  assertAudienceFilterNarrowed,
  assertTestEmailAllowed,
  campaignAudienceHasIncludes,
  isExplicitAllAudience,
  isSendableCampaignAudience,
  isTestEmailAllowed,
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

test("resolveCampaignSendAudience reads camelCase audienceDefinition (alias miss)", () => {
  const filter = resolveCampaignSendAudience({
    campaign: { subscriber_filter: { list_ids: ["campaign"] } },
    revision: { audienceDefinition: { list_ids: ["camel"] } },
  });
  assert.deepEqual(filter, { list_ids: ["camel"] });
});

test("resolveCampaignSendAudience falls back to campaign filter", () => {
  const filter = resolveCampaignSendAudience({
    campaign: { subscriber_filter: { list_ids: ["fallback"] } },
    revision: {},
  });
  assert.deepEqual(filter, { list_ids: ["fallback"] });
});

test("resolveCampaignSendAudience fails closed when includes are dropped", () => {
  assert.throws(
    () =>
      resolveCampaignSendAudience({
        campaign: { subscriber_filter: { list_ids: ["emlist_1"] } },
        revision: { audience_definition: { exclude_tags: ["internal"] } },
      }),
    /include filter missing/,
  );
});

test("resolveCampaignSendAudience fails closed on missing/empty audience", () => {
  assert.throws(
    () => resolveCampaignSendAudience({ campaign: {}, revision: {} }),
    /missing, empty, or not an explicit all-store/,
  );
  assert.throws(
    () =>
      resolveCampaignSendAudience({
        campaign: { subscriber_filter: null },
        revision: { audience_definition: null },
      }),
    /missing, empty, or not an explicit all-store/,
  );
});

test("assertAudienceFilterNarrowed rejects full-store send with includes", () => {
  assert.throws(
    () =>
      assertAudienceFilterNarrowed({
        campaignId: "emcamp_test",
        filter: { list_ids: ["emlist_1"] },
        matchedCount: 1610,
        subscribedCount: 1610,
      }),
    /did not narrow recipients/,
  );
  assert.doesNotThrow(() =>
    assertAudienceFilterNarrowed({
      filter: { list_ids: ["emlist_1"] },
      matchedCount: 1,
      subscribedCount: 1610,
    }),
  );
  assert.doesNotThrow(() =>
    assertAudienceFilterNarrowed({
      filter: { audience_mode: "all" },
      matchedCount: 1610,
      subscribedCount: 1610,
    }),
  );
  assert.throws(
    () =>
      assertAudienceFilterNarrowed({
        filter: null,
        matchedCount: 1610,
        subscribedCount: 1610,
      }),
    /not an include constraint/,
  );
});

test("test email allowlist is fail-closed and exact/domain aware", () => {
  assert.equal(isTestEmailAllowed("a@b.com", []), false);
  assert.equal(
    isTestEmailAllowed("delivered@resend.dev", ["delivered@resend.dev"]),
    true,
  );
  assert.equal(
    isTestEmailAllowed("delivered+p0@resend.dev", ["*@resend.dev"]),
    true,
  );
  assert.equal(isTestEmailAllowed("real@customer.com", ["*@resend.dev"]), false);
  assert.throws(() => assertTestEmailAllowed("real@customer.com", []), /not configured/);
  assert.throws(
    () => assertTestEmailAllowed("real@customer.com", ["*@resend.dev"]),
    /not on the controlled allowlist/,
  );
});
