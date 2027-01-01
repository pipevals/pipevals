/**
 * How many objects and arrays may lie inside each other in the JSON that we
 * keep. React and JSON.stringify call themselves for each level, so from a few
 * thousand levels on they end in a RangeError on the server, and the page that
 * shows the value never finishes.
 */
export const MAX_JSON_DEPTH = 100;

const isContainer = (value: unknown) => typeof value === "object" && value !== null;

/** Whether a JSON value has more levels than `MAX_JSON_DEPTH`. */
export function isTooDeep(value: unknown): boolean {
  // Level by level and without calling itself, so no value is too deep for it.
  let level = [value].filter(isContainer);
  for (let depth = 1; level.length > 0; depth++) {
    if (depth > MAX_JSON_DEPTH) return true;
    level = level.flatMap((container) => Object.values(container as object).filter(isContainer));
  }
  return false;
}
