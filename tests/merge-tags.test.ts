import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMergeTagContext,
  preprocessMergeTags,
  renderHandlebarsTemplate,
  translateKlaviyoExpression,
  translateMailchimpMergeTags,
} from "@ermes/core";

test("translates Klaviyo default/lookup/escape pipes", () => {
  assert.equal(
    translateKlaviyoExpression("first_name|default:'there'|escape"),
    'default first_name "there"',
  );
  assert.equal(
    translateKlaviyoExpression(
      "person|lookup:'Custom Property Name'|default:'fallback'",
    ),
    'default (lookup person "Custom Property Name") "fallback"',
  );
});

test("renders Common Merge Tags with defaults", () => {
  const html = renderHandlebarsTemplate(
    "Hi {{ first_name|default:'there' }}, {{ full_name|default:'friend' }} [{{ email }}] {{ person|lookup:'VIP Tier'|default:'standard' }} {{ event.order_number }}",
    buildMergeTagContext({
      email: "a@example.com",
      first_name: "",
      last_name: "",
      properties: { "VIP Tier": "gold" },
      event: { order_number: "#TM1" },
    }),
  );
  assert.equal(html, "Hi there, friend [a@example.com] gold #TM1");
});

test("uses first_name when present instead of default", () => {
  const html = renderHandlebarsTemplate(
    "Hi {{ first_name|default:'there' }}",
    buildMergeTagContext({
      email: "a@example.com",
      first_name: "Sarah",
    }),
  );
  assert.equal(html, "Hi Sarah");
});

test("translates Mailchimp FNAME IF/ELSE blocks", () => {
  const source =
    "*|IF:FNAME|*Hi *|FNAME|*,*|ELSE:|*Hi there,*|END:IF|* (*|EMAIL|*)";
  const prepared = translateMailchimpMergeTags(source);
  assert.match(prepared, /\{\{#if first_name\}\}/);
  const html = renderHandlebarsTemplate(
    prepared,
    buildMergeTagContext({
      email: "b@example.com",
      first_name: "",
    }),
  );
  assert.equal(html, "Hi there, (b@example.com)");
});

test("preprocess applies Mailchimp then Klaviyo pipes", () => {
  const out = preprocessMergeTags(
    "*|IF:FNAME|*{{ first_name|default:'there' }}*|ELSE:|*friend*|END:IF|*",
  );
  assert.match(out, /\{\{#if first_name\}\}/);
  assert.match(out, /\{\{default first_name "there"\}\}/);
  assert.equal(
    renderHandlebarsTemplate(
      out,
      buildMergeTagContext({ email: "x@y.com", first_name: "" }),
    ),
    "friend",
  );
});

test("strips Mailchimp preview IF shells and cart/product leftovers", () => {
  const out = translateMailchimpMergeTags(
    "*|IF:MC_PREVIEW_TEXT|**|MC_PREVIEW_TEXT|**|END:IF|* " +
      '<img src="*|PRODUCT:IMAGE_URL [$type=abandonedCart,$index=0]|*" />' +
      '<a href="*|CART:URL [$send_time=1]|*">bag</a>',
  );
  assert.equal(out.includes("*|IF:MC_PREVIEW_TEXT|*"), false);
  assert.equal(out.includes("*|PRODUCT:"), false);
  assert.match(out, /\{\{preview_text\}\}/);
  assert.match(out, /\{\{checkout_url\}\}/);
  assert.match(out, /src=""/);
});

test("strips abandoned-cart wrappers and LIST_ADDRESSLINE_TEXT", () => {
  const out = translateMailchimpMergeTags(
    "*|ABANDONED_CART:[$total=2]|*items*|END:ABANDONED_CART|* *|LIST_ADDRESSLINE_TEXT|*",
  );
  assert.equal(out.includes("*|ABANDONED_CART:"), false);
  assert.equal(out.includes("*|END:ABANDONED_CART|*"), false);
  assert.equal(out.includes("*|LIST_ADDRESSLINE_TEXT|*"), false);
  assert.match(out, /items/);
});
