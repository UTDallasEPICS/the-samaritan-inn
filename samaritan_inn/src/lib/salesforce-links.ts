// Cleaning/validation for the values that link app users to Salesforce:
// - residents: User.salesforceContactId (a Salesforce Contact record ID)
// - staff:     User.salesforceEmail     (the Salesforce username used to sign in as them)

export const STAFF_ROLES = ['admin', 'caseworker', 'lead_lifecoach'] as const;

export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && (STAFF_ROLES as readonly string[]).includes(role);
}

type NormalizeResult = { ok: true; value: string | null } | { ok: false; error: string };

const SALESFORCE_ID_PATTERN = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trims a Salesforce record ID. Blank -> null (unlinked). Must be 15 or 18 letters/numbers. */
export function normalizeSalesforceId(raw: unknown): NormalizeResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'Salesforce ID must be text.' };
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  if (!SALESFORCE_ID_PATTERN.test(value)) {
    return { ok: false, error: 'Salesforce ID must be 15 or 18 letters and numbers.' };
  }
  return { ok: true, value };
}

/** Trims and lowercases a Salesforce email/username. Blank -> null (unlinked). */
export function normalizeSalesforceEmail(raw: unknown): NormalizeResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false, error: 'Salesforce email must be text.' };
  const value = raw.trim().toLowerCase();
  if (!value) return { ok: true, value: null };
  if (value.length > 254 || !EMAIL_PATTERN.test(value)) {
    return { ok: false, error: 'Enter a valid Salesforce email, like jane@org.com.' };
  }
  return { ok: true, value };
}

/** Case- and whitespace-insensitive email comparison (Jane@Org.com === jane@org.com). */
export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
