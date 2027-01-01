import { readings, unescaped } from "./escapes";

export const SECRET_NAME = /^[A-Z][A-Z0-9_]*$/;
export const MAX_SECRET_NAME_LENGTH = 64;
export const MAX_SECRET_VALUE_BYTES = 16 * 1024;

/** Values shorter than this aren't redacted, so a secret like "1" doesn't hide every 1. */
export const MIN_REDACTED_LENGTH = 4;

const REFERENCE = /\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g;

export type ResolvedSecrets = ReadonlyMap<string, string>;

function mapStrings(value: unknown, fn: (s: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)]));
  }
  return value;
}

/** Names referenced as `{{secrets.NAME}}` anywhere in a value's strings. */
export function findSecretReferences(value: unknown): string[] {
  const names = new Set<string>();
  mapStrings(value, (s) => {
    for (const match of s.matchAll(REFERENCE)) names.add(match[1]);
    return s;
  });
  return [...names];
}

/** Replaces each `{{secrets.NAME}}` with its resolved value. */
export function substituteSecrets<T>(value: T, resolved: ResolvedSecrets): T {
  return mapStrings(value, (s) =>
    s.replace(REFERENCE, (ref, name: string) => resolved.get(name) ?? ref),
  ) as T;
}

/**
 * Swaps each `{{secrets.NAME}}` in a config for a placeholder that only this
 * call knows. Fill in the config's templates from run data, then pass the
 * result to `reveal`: it replaces those placeholders and nothing else, so a
 * reference arriving in run data stays text even when the config loaded
 * that secret, and a secret's value is never read as a template.
 */
export function shieldSecretReferences<T>(value: T): {
  shielded: T;
  reveal: <U>(filled: U, resolved: ResolvedSecrets) => U;
} {
  const nonce = crypto.randomUUID();
  const placeholder = new RegExp(`\u0000${nonce}:([A-Z][A-Z0-9_]*)\u0000`, "g");
  return {
    shielded: mapStrings(value, (s) =>
      s.replace(REFERENCE, (_, name: string) => `\u0000${nonce}:${name}\u0000`),
    ) as T,
    reveal: (filled, resolved) =>
      mapStrings(filled, (s) =>
        s.replace(placeholder, (_, name: string) => resolved.get(name) ?? `{{secrets.${name}}}`),
      ) as typeof filled,
  };
}

/**
 * A secret as written, as a form and a request's URL carry it, which is how an
 * API that echoes the request returns it, and each of them without its escapes.
 */
function sentForms(secret: string): string[] {
  // A form sends a space as a plus sign, and reads a plus sign as a space.
  const forms = [secret, secret.replaceAll(" ", "+"), secret.replaceAll("+", " ")];
  // As the whole URL, in the path and in the query: each folds and escapes
  // other characters. The slash keeps a space at the end, which URL drops.
  for (const start of ["", "https://host/", "https://host/?"]) {
    const url = URL.parse(`${start}${secret}/`);
    if (url) forms.push(url.href.slice(start.length, -1));
  }
  // A backslash at the end is left out: in a text, it escapes what follows.
  return [...forms, ...forms.map((form) => unescaped(form).trim().replace(/\\$/, ""))];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A whole number, also one in hexadecimal, octal or binary. */
function parseInteger(text: string): bigint | undefined {
  try {
    return BigInt(text);
  } catch {
    return undefined;
  }
}

/** What to look for, each with the label that replaces it. */
type Labelled<T> = [value: T, label: string][];

/**
 * The texts that are a secret: its value, also without the space around it, the
 * text inside a quoted JSON string, JSON or a number as JavaScript prints it,
 * and a whole number in decimal with all its digits, some of which JavaScript
 * drops past 2^53.
 */
function textsOf(secret: string): string[] {
  const texts = new Set([secret]);
  // The loop also reaches the texts it adds.
  for (const text of texts) {
    if (text.length < MIN_REDACTED_LENGTH) continue;
    texts.add(text.trim());
    const number = Number(text);
    if (!Number.isNaN(number)) texts.add(String(number));
    const integer = parseInteger(text);
    if (integer !== undefined) texts.add(String(integer));
    const parsed = parseJson(text);
    if (typeof parsed === "string") texts.add(parsed);
    if (isObject(parsed)) texts.add(JSON.stringify(parsed));
  }
  return [...texts].filter((text) => text.length >= MIN_REDACTED_LENGTH);
}

function labelledTexts(resolved: ResolvedSecrets): Labelled<string> {
  return [...resolved].flatMap(([name, value]) =>
    textsOf(value).map((text): [string, string] => [text, `[secret ${name}]`]),
  );
}

/**
 * The texts in each form they are sent in. Secrets that share a value get the
 * first one's label. A label stands for itself, so redacting text again keeps
 * its labels, even when a secret's value is part of one.
 */
function labelledForms(texts: Labelled<string>): Map<string, string> {
  const labels = new Map<string, string>();
  for (const [text, label] of texts) {
    for (const form of [...sentForms(text), label]) {
      if (form.length >= MIN_REDACTED_LENGTH && !labels.has(form)) labels.set(form, label);
    }
  }
  return labels;
}

/**
 * Text that Number reads though it isn't written in decimal: blank text, as 0,
 * and hexadecimal, octal and binary. It counts as the decimal digits textsOf
 * adds for it, if there are 4 or more, so "0x01" doesn't hide every 1.
 */
const NOT_DECIMAL = /^\s*(0[box]|$)/i;

/**
 * The numbers that are a secret. An API that returns a secret as a JSON number
 * drops its leading zeros, and JSON.parse the digits past 2^53. Number drops
 * the same ones here, so the two compare equal.
 *
 * As for text, only the length of the secret itself counts: with a secret like
 * "0001", every number 1 becomes its label.
 */
function labelledNumbers(texts: Labelled<string>): Map<number, string> {
  const labels = new Map<number, string>();
  for (const [text, label] of texts) {
    const number = Number(text);
    if (Number.isNaN(number) || NOT_DECIMAL.test(text)) continue;
    if (!labels.has(number)) labels.set(number, label);
  }
  return labels;
}

/**
 * The objects and arrays that are a secret read as JSON. Empty ones don't
 * count, so a secret like "[  ]" doesn't hide every [].
 */
function labelledObjects(texts: Labelled<string>): Labelled<Record<string, unknown>> {
  const objects: Labelled<Record<string, unknown>> = [];
  for (const [text, label] of texts) {
    const object = parseJson(text);
    if (isObject(object) && Object.keys(object).length > 0) objects.push([object, label]);
  }
  return objects;
}

/**
 * Whether a JSON value has everything a secret one has. An object may have more
 * entries, in any order. An array needs as many items, and as every object has
 * the entries of an empty one, only an empty object does for that.
 */
function holds(value: unknown, secret: unknown): boolean {
  if (!isObject(value) || !isObject(secret)) return value === secret;
  if (Array.isArray(value) !== Array.isArray(secret)) return false;
  if (Array.isArray(secret) && value.length !== secret.length) return false;
  const keys = Object.keys(secret);
  if (keys.length === 0) return Object.keys(value).length === 0;
  return keys.every((key) => Object.hasOwn(value, key) && holds(value[key], secret[key]));
}

/** A part of a text, and the label that replaces it. */
type Match = { start: number; end: number; label: string };

/** Matches in order. Those that overlap become one, with the label of the longest. */
function joinOverlaps(matches: Match[]): Match[] {
  const joined: Match[] = [];
  let longest = 0;
  for (const match of matches.sort((a, b) => a.start - b.start)) {
    const length = match.end - match.start;
    const last = joined.at(-1);
    if (!last || match.start >= last.end) {
      joined.push({ ...match });
      longest = length;
      continue;
    }
    last.end = Math.max(last.end, match.end);
    if (length > longest) {
      last.label = match.label;
      longest = length;
    }
  }
  return joined;
}

/**
 * Replaces each form with its label, also where the text escapes some of its
 * characters. The text around a match stays as written, and a label is never
 * searched, so labels can't nest.
 *
 * It doesn't match one pattern of all the forms, because V8 refuses a pattern
 * as long as a large secret's encoded form, in an error that quotes it.
 */
function redactString(s: string, forms: Map<string, string>): string {
  const matches: Match[] = [];
  for (const { text, placeOf } of readings(s)) {
    for (const [form, label] of forms) {
      let at = text.indexOf(form);
      while (at !== -1) {
        const end = at + form.length;
        matches.push({ start: placeOf(at), end: placeOf(end), label });
        at = text.indexOf(form, end);
      }
    }
  }
  let redacted = "";
  let read = 0;
  for (const { start, end, label } of joinOverlaps(matches)) {
    redacted += s.slice(read, start) + label;
    read = end;
  }
  return redacted + s.slice(read);
}

/**
 * Replaces every resolved secret value with `[secret NAME]`: wherever it occurs
 * in a value's strings and object keys, a number that is the whole secret, and
 * the object or array that a JSON secret reads as. When an object has more
 * entries than the secret's, each of the secret's becomes the label.
 *
 * A number that only contains the digits is another number, such as a time or a
 * score, and stays one. An object that has only some of the secret's entries
 * stays too, because a region or a model's name occurs in honest answers.
 */
export function redactSecrets<T>(value: T, resolved: ResolvedSecrets): T {
  if (resolved.size === 0) return value;
  const texts = labelledTexts(resolved);
  const forms = labelledForms(texts);
  const numbers = labelledNumbers(texts);
  const objects = labelledObjects(texts);
  const redact = (v: unknown): unknown => {
    if (typeof v === "string") return redactString(v, forms);
    if (typeof v === "number") return numbers.get(v) ?? v;
    if (!isObject(v)) return v;
    const held = objects.filter(([secret]) => holds(v, secret));
    const whole = held.find(([secret]) => Object.keys(secret).length === Object.keys(v).length);
    if (whole) return whole[1];
    if (Array.isArray(v)) return v.map(redact);
    const labelAt = (key: string) => held.find(([secret]) => Object.hasOwn(secret, key))?.[1];
    return Object.fromEntries(
      Object.entries(v).map(([key, child]) => [
        redactString(key, forms),
        labelAt(key) ?? redact(child),
      ]),
    );
  };
  return redact(value) as T;
}

/** Redacts an error's message and stack in place, keeping its class. */
export function redactError(error: unknown, resolved: ResolvedSecrets): unknown {
  if (resolved.size === 0) return error;
  if (error instanceof Error) {
    const forms = labelledForms(labelledTexts(resolved));
    error.message = redactString(error.message, forms);
    if (error.stack) error.stack = redactString(error.stack, forms);
    if (error.cause !== undefined) error.cause = redactError(error.cause, resolved);
    return error;
  }
  return redactSecrets(error, resolved);
}
