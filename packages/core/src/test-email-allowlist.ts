import { normalizeEmail } from "./validation.js";

/**
 * Controlled-address gate for test / dry-run deliveries.
 * Does not rely on campaign audience filters — every test send must pass this.
 *
 * Configure with comma-separated entries in ERMES_TEST_EMAIL_ALLOWLIST:
 * - exact address: delivered@resend.dev
 * - domain suffix: *@resend.dev
 *
 * An empty / unset allowlist blocks all test sends (fail closed).
 */
export function parseTestEmailAllowlist(
  raw: string | undefined | null = process.env.ERMES_TEST_EMAIL_ALLOWLIST,
): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isTestEmailAllowed(
  email: string,
  allowlist: string[] = parseTestEmailAllowlist(),
): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || allowlist.length === 0) {
    return false;
  }
  return allowlist.some((entry) => {
    if (entry.startsWith("*@")) {
      return normalized.endsWith(entry.slice(1));
    }
    return normalized === entry;
  });
}

export function assertTestEmailAllowed(
  email: string,
  allowlist: string[] = parseTestEmailAllowlist(),
): void {
  const normalized = normalizeEmail(email);
  if (allowlist.length === 0) {
    throw new Error(
      "Test email allowlist is not configured (set ERMES_TEST_EMAIL_ALLOWLIST)",
    );
  }
  if (!isTestEmailAllowed(normalized, allowlist)) {
    throw new Error(
      `Test recipient is not on the controlled allowlist: ${normalized}`,
    );
  }
}
