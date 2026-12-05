// Cleaning/validation for the values that link app users to Salesforce:
// - residents: User.salesforceContactId (a Salesforce Contact record ID)
// - staff:     User.salesforceUsername  (the Salesforce username used to sign in as them)

export const STAFF_ROLES = ['admin', 'caseworker', 'lead_lifecoach'] as const;

export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && (STAFF_ROLES as readonly string[]).includes(role);
}

type NormalizeResult = { ok: true; value: string | null } | { ok: false; error: string };

const SALESFORCE_ID_PATTERN = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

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
