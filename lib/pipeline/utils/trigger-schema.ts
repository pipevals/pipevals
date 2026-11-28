/**
 * Returns a stored trigger schema as a plain object. Anything else (null,
 * legacy array schemas, primitives) becomes `{}`, an empty schema.
 */
export function normalizeTriggerSchema(
  stored: unknown,
): Record<string, unknown> {
  return typeof stored === "object" && stored !== null && !Array.isArray(stored)
    ? (stored as Record<string, unknown>)
    : {};
}
