import assert from "node:assert/strict";
import test from "node:test";

import {
  assertAudienceFilterNarrowed,
  campaignAudienceHasIncludes,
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
        // Non-empty revision audience without includes wins the prefer path,
        // which must not silently drop the campaign's list/segment/tag include.
        revision: { audience_definition: { exclude_tags: ["internal"] } },
      }),
    /include filter missing/,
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
      filter: null,
      matchedCount: 1610,
      subscribedCount: 1610,
    }),
  );
});
