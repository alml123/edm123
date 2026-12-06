/**
 * Ermes Common Merge Tags — one vocabulary for every store.
 *
 * Authors can use either:
 *   1) Ermes / Handlebars helpers (canonical at render time)
 *   2) Klaviyo-style pipes (translated before Handlebars compile)
 *   3) Common Mailchimp merge fields (translated before Handlebars compile)
 *
 * Common Merge Tags
 * - First name: {{ first_name|default:'there' }}
 * - Last name: {{ last_name|default:'' }}
 * - Full name: {{ full_name|default:'friend' }}
 * - Email address: {{ email }}
 * - Custom profile property:
 *     {{ person|lookup:'Custom Property Name'|default:'fallback' }}
 * - Event property (metric-triggered flows):
 *     {{ event.PropertyName }}
 */

export const COMMON_MERGE_TAG_EXAMPLES = [
  "{{ first_name|default:'there' }}",
  "{{ last_name|default:'' }}",
  "{{ full_name|default:'friend' }}",
  "{{ email }}",
  "{{ person|lookup:'Custom Property Name'|default:'fallback' }}",
  "{{ event.PropertyName }}",
] as const;

export type MergeTagPersonInput = {
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  properties?: Record<string, unknown> | null;
};

function cleanName(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function buildFullName(
  firstName?: string | null,
  lastName?: string | null,
): string {
  return [cleanName(firstName), cleanName(lastName)].filter(Boolean).join(" ");
}

/**
 * Standard person + event context injected into every email render.
 * Existing top-level keys (first_name, email, …) stay for Handlebars templates.
 */
export function buildMergeTagContext(input: {
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  properties?: Record<string, unknown> | null;
  event?: Record<string, unknown> | null;
}): Record<string, unknown> {
  const firstName = cleanName(input.first_name);
  const lastName = cleanName(input.last_name);
  const fullName = buildFullName(firstName, lastName);
  const properties =
    input.properties && typeof input.properties === "object"
      ? { ...input.properties }
      : {};

  return {
    email: input.email,
    first_name: firstName,
    last_name: lastName,
    full_name: fullName,
    person: {
      ...properties,
      email: input.email,
      first_name: firstName,
      last_name: lastName,
      full_name: fullName,
    },
    event:
      input.event && typeof input.event === "object" ? { ...input.event } : {},
  };
}

/** Quote a pipe-filter literal for Handlebars. */
function quoteLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    const inner = trimmed
      .slice(1, -1)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    return `"${inner}"`;
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  if (trimmed === "true" || trimmed === "false" || trimmed === "null") {
    return trimmed;
  }
  const inner = trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${inner}"`;
}

function asHandlebarsArg(expr: string): string {
  // Helper calls contain spaces and must be parenthesized as subexpressions.
  return /\s/.test(expr) && !(expr.startsWith("(") && expr.endsWith(")"))
    ? `(${expr})`
    : expr;
}

/**
 * Translate one Klaviyo-style expression into Handlebars.
 * Example: `first_name|default:'there'|escape`
 *       → `default first_name "there"`
 * Nested: `person|lookup:'VIP'|default:'x'`
 *       → `default (lookup person "VIP") "x"`
 */
export function translateKlaviyoExpression(expression: string): string {
  const parts = expression
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return expression.trim();

  let expr = parts[0];
  let forceUnescape = false;

  for (const filter of parts.slice(1)) {
    const match = /^([a-zA-Z_][\w]*)(?:\s*:\s*(.+))?$/.exec(filter);
    if (!match) continue;
    const name = match[1].toLowerCase();
    const arg = match[2];

    if (name === "default") {
      expr = `default ${asHandlebarsArg(expr)} ${quoteLiteral(arg ?? '""')}`;
      continue;
    }
    if (name === "lookup") {
      expr = `lookup ${asHandlebarsArg(expr)} ${quoteLiteral(arg ?? '""')}`;
      continue;
    }
    if (name === "escape" || name === "htmlencode") {
      // Handlebars {{ }} already HTML-escapes.
      continue;
    }
    if (name === "safe" || name === "safe_html" || name === "raw") {
      forceUnescape = true;
      continue;
    }
    if (name === "upper" || name === "uppercase") {
      expr = `uppercase ${asHandlebarsArg(expr)}`;
      continue;
    }
    if (name === "lower" || name === "lowercase") {
      expr = `lowercase ${asHandlebarsArg(expr)}`;
      continue;
    }
    // Unknown filters are dropped so render still succeeds.
  }

  return forceUnescape ? `{${expr}}` : expr;
}

/**
 * Rewrite `{{ first_name|default:'there'|escape }}` style tags.
 * Leaves native Handlebars helpers / #if blocks alone when no pipe is present.
 */
export function translateKlaviyoPipes(template: string): string {
  return template.replace(
    /\{\{\{?\s*([^#/>][^}|]*?(?:\|[^}]+)+)\s*\}?\}\}/g,
    (full, expression: string) => {
      const trimmed = expression.trim();
      if (!trimmed.includes("|")) return full;
      // Ignore Handlebars partials / comments-like noise.
      if (trimmed.startsWith("!") || trimmed.startsWith(">")) return full;
      const translated = translateKlaviyoExpression(trimmed);
      // forceUnescape returns `{expr}` marker → emit triple-stash.
      if (translated.startsWith("{") && translated.endsWith("}")) {
        return `{{{${translated.slice(1, -1).trim()}}}}`;
      }
      return `{{${translated}}}`;
    },
  );
}

/**
 * Translate common Mailchimp merge tags / simple IF:FNAME blocks.
 * Complex product/cart tags are left in place (authors should replace them).
 */
export function translateMailchimpMergeTags(template: string): string {
  let out = template;

  // *|IF:FNAME|* … *|ELSE:|* … *|END:IF|*
  out = out.replace(
    /\*\|IF:FNAME\|\*([\s\S]*?)\*\|ELSE:\|\*([\s\S]*?)\*\|END:IF\|\*/gi,
    "{{#if first_name}}$1{{else}}$2{{/if}}",
  );
  out = out.replace(
    /\*\|IF:FNAME\|\*([\s\S]*?)\*\|END:IF\|\*/gi,
    "{{#if first_name}}$1{{/if}}",
  );
  out = out.replace(
    /\*\|IF:LNAME\|\*([\s\S]*?)\*\|ELSE:\|\*([\s\S]*?)\*\|END:IF\|\*/gi,
    "{{#if last_name}}$1{{else}}$2{{/if}}",
  );
  out = out.replace(
    /\*\|IF:LNAME\|\*([\s\S]*?)\*\|END:IF\|\*/gi,
    "{{#if last_name}}$1{{/if}}",
  );

  // Preview-text / abandoned-product IF wrappers — keep inner content when useful,
  // drop Mailchimp-only condition shells so they never leak as raw tags.
  out = out.replace(
    /\*\|IF:MC_PREVIEW_TEXT\|\*([\s\S]*?)\*\|END:IF\|\*/gi,
    "$1",
  );
  out = out.replace(/\*\|IF:MC_PREVIEW_TEXT\|\*/gi, "");
  out = out.replace(/\*\|IF:MC_AB_PR_\d+_ID\|\*/gi, "");

  // Strip archive-only wrappers so storefront sends still render.
  out = out.replace(/\*\|IFNOT:ARCHIVE_PAGE\|\*/gi, "");
  out = out.replace(/\*\|IF:ARCHIVE_PAGE\|\*[\s\S]*?\*\|END:IF\|\*/gi, "");
  out = out.replace(/\*\|END:IF\|\*/gi, "");

  const simple: Record<string, string> = {
    "*|FNAME|*": "{{first_name}}",
    "*|LNAME|*": "{{last_name}}",
    "*|EMAIL|*": "{{email}}",
    "*|MC:SUBJECT|*": "{{subject}}",
    "*|MC_PREVIEW_TEXT|*": "{{preview_text}}",
    "*|CURRENT_YEAR|*": "{{current_year}}",
    "*|LIST:COMPANY|*": "{{store_name}}",
    "*|LIST:DESCRIPTION|*": "{{store_name}}",
    "*|HTML:LIST_ADDRESS|*": "{{store_url}}",
    "*|LIST:ADDRESSLINE|*": "{{store_url}}",
    "*|LIST_ADDRESSLINE_TEXT|*": "",
    "*|LIST_ADDRESS|*": "{{store_url}}",
    "*|ARCHIVE|*": "{{store_url}}",
    "*|UPDATE_PROFILE|*": "{{preferences_url}}",
    "*|UNSUB|*": "{{unsubscribe_url}}",
  };
  for (const [from, to] of Object.entries(simple)) {
    out = out.split(from).join(to);
  }

  // Leftover Mailchimp cart/product tags cannot render in Ermes — blank them
  // so customers never see raw *|PRODUCT:…|* / *|CART:…|* strings. Authors
  // should replace those blocks with {{#each items}} / {{checkout_url}}.
  out = out.replace(/\*\|CART:[^*]+\|\*/gi, "{{checkout_url}}");
  out = out.replace(/\*\|PRODUCT:[^*]+\|\*/gi, "");
  // Abandoned-cart wrapper tags from Mailchimp text exports.
  out = out.replace(/\*\|ABANDONED_CART:[^*]*\|\*/gi, "");
  out = out.replace(/\*\|END:ABANDONED_CART\|\*/gi, "");

  return out;
}

/** Full preprocess pass before Handlebars.compile. */
export function preprocessMergeTags(template: string): string {
  return translateKlaviyoPipes(translateMailchimpMergeTags(template));
}
