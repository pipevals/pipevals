import { defaultConfigs, type StepType } from "./types";

type Fields = Record<string, unknown>;
/** Whether a stored value is of a kind that works in its place. */
type Check = (value: unknown) => boolean;

const isSet: Check = (value) => value !== undefined && value !== null;
const isText: Check = (value) => typeof value === "string";
const isNumber: Check = (value) =>
  typeof value === "number" || (isText(value) && !Number.isNaN(Number(value)));
/** Inputs and runs make a text of it. `String` throws if that is impossible. */
const isPrintable: Check = (value) => isSet(value) && isText(String(value));
/** React shows it: anything but an object, or a list with one in it. */
const isRenderable: Check = (value) =>
  Array.isArray(value) ? value.every(isRenderable) : typeof value !== "object" || value === null;
const optional =
  (check: Check): Check =>
  (value) =>
    !isSet(value) || check(value);
const isList = (value: unknown, check: Check) => Array.isArray(value) && value.every(check);
/** A value for each name. In a list, the places are the names. */
const isRows: Check = (value) =>
  typeof value === "object" && value !== null && Object.values(value).every(optional(isPrintable));

/**
 * What the page and a run need of each field. This is about the kind of a value
 * only: an unfinished step, say with an empty URL, is fine. A field that isn't
 * here works with any value.
 */
const CHECKS: Record<StepType, Record<string, Check>> = {
  api_request: {
    url: isText,
    method: isText,
    // A text is one reference, such as `trigger.headers`, to all headers.
    headers: optional((value) => isText(value) || isRows(value)),
    timeoutMs: optional(isNumber),
  },
  ai_sdk: {
    model: isText,
    promptTemplate: isPrintable,
    temperature: optional(isNumber),
    maxTokens: optional(isNumber),
  },
  sandbox: {
    runtime: isText,
    code: isText,
    timeout: optional(isNumber),
    allowDomains: optional((value) => isList(value, isText)),
    env: optional(isRows),
  },
  condition: {
    expression: isText,
    // Only the first two are used.
    handles: (value) => Array.isArray(value) && value.slice(0, 2).every(isText),
  },
  transform: { mapping: isRows },
  metric_capture: { metrics: isRows },
  human_review: { display: isRows, rubric: isRubric, requiredReviewers: optional(isNumber) },
};

/** What the settings panel and the review page need of a rubric field. */
function rubricChecks({ type, label }: Fields): Record<string, Check> {
  // The review page shows the name where there is no label.
  const isTitle: Check = (name) =>
    isRenderable(name) || (isPrintable(name) && isSet(label) && isRenderable(label));
  switch (type) {
    case "rating":
      return {
        name: isTitle,
        label: isRenderable,
        min: optional(isPrintable),
        max: isRenderable,
      };
    case "boolean":
      return { name: optional(isPrintable), label: isRenderable };
    case "text":
      return { name: isTitle, label: isRenderable, placeholder: optional(isPrintable) };
    case "select":
      return {
        name: isTitle,
        label: isRenderable,
        options: (value) => isList(value, isRenderable),
      };
    default:
      return { name: optional(isPrintable), type: optional(isPrintable) };
  }
}

/** The names of the fields whose value isn't of the right kind. */
function wrongFields(checks: Record<string, Check>, fields: Fields): string[] {
  return Object.keys(checks).filter((name) => {
    try {
      return !checks[name](fields[name]);
    } catch {
      return true;
    }
  });
}

/** The same object if nothing is wrong. */
function repair(checks: Record<string, Check>, fields: Fields, defaults: Fields): Fields {
  const wrong = wrongFields(checks, fields);
  if (wrong.length === 0) return fields;
  return { ...fields, ...Object.fromEntries(wrong.map((name) => [name, defaults[name]])) };
}

/** Whether the settings panel and the review page can show what a stored rubric holds. */
export function isRubric(stored: unknown): boolean {
  return (
    Array.isArray(stored) &&
    stored.every((field) => isSet(field) && wrongFields(rubricChecks(field), field).length === 0)
  );
}

const NEW_RUBRIC_FIELD: Fields = { name: "", min: 1, max: 5, options: [] };

/** Keeps the fields that are fine, and the good parts of the others. */
function repairRubric(stored: unknown): unknown[] {
  if (!Array.isArray(stored)) return [];
  return stored.filter(isSet).map((field) => repair(rubricChecks(field), field, NEW_RUBRIC_FIELD));
}

/**
 * A step's settings as the page can use them. Any JSON can be stored as
 * settings, so a value of the wrong kind becomes the one that a new step has.
 * Everything else stays, also fields that no step knows.
 */
export function readConfig(type: string | undefined, stored: unknown): Fields {
  const isObject = typeof stored === "object" && stored !== null && !Array.isArray(stored);
  const config = isObject ? (stored as Fields) : {};
  const checks = CHECKS[type as StepType];
  // The trigger has no settings.
  if (!checks) return config;
  const defaults: Fields = { ...defaultConfigs[type as StepType] };
  if (type === "human_review") defaults.rubric = repairRubric(config.rubric);
  return repair(checks, config, defaults);
}
