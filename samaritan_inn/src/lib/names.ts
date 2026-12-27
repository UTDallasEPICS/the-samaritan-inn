export const MAX_NAME_LENGTH = 100;

/**
 * Trims and collapses whitespace in a user-entered name.
 * Returns null when the value isn't a usable name (not a string, empty, or too long).
 */
export function normalizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_NAME_LENGTH) return null;
  return name;
}

/** First word of a full name, e.g. "Sarah Lee" -> "Sarah". Falls back when the name is blank. */
export function getFirstName(name: string | null | undefined, fallback = 'there'): string {
  return name?.trim().split(/\s+/)[0] || fallback;
}
