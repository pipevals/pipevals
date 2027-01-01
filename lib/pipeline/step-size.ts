import { FatalError } from "workflow";
import { isTooDeep, MAX_JSON_DEPTH } from "@/lib/json-depth";

/** For what a step takes in to send, and for what it gives back. An API's answer has up to half. */
export const MAX_STEP_SIZE = 2 * 1024 * 1024;

/**
 * How many characters the JSON of a value has, escapes aside. It ends as soon
 * as they are more than `limit`: a value can hold the same part many times, so
 * its JSON can be far larger than the value itself.
 */
export function jsonSize(value: unknown, limit = Infinity): number {
  let size = 0;
  const open = [value];
  while (open.length > 0 && size <= limit) {
    const next = open.pop();
    if (typeof next === "string") {
      size += next.length + 2;
    } else if (typeof next === "object" && next !== null) {
      const names = Array.isArray(next) ? [] : Object.keys(next);
      const parts: unknown[] = Array.isArray(next) ? next : Object.values(next);
      size += 2 + Math.max(parts.length - 1, 0);
      for (const name of names) size += name.length + 3;
      if (size > limit) break;
      for (const part of parts) open.push(part);
    } else {
      size += String(next).length;
    }
  }
  return size;
}

/** Ends a step whose output is too large, or nested too deep, to be saved and handed on. */
export function checkOutput(output: unknown): void {
  if (jsonSize(output, MAX_STEP_SIZE) > MAX_STEP_SIZE) {
    throw new FatalError(
      "The step's output is larger than 2 MB. Pass on only what later steps need.",
    );
  }
  if (isTooDeep(output)) {
    throw new FatalError(`The step's output is nested more than ${MAX_JSON_DEPTH} levels deep`);
  }
}
