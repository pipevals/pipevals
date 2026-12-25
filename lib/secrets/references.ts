export const SECRET_NAME = /^[A-Z][A-Z0-9_]*$/;
export const MAX_SECRET_NAME_LENGTH = 64;
export const MAX_SECRET_VALUE_BYTES = 16 * 1024;

/** Values shorter than this aren't redacted, so a secret like "1" doesn't hide every 1. */
export const MIN_REDACTED_LENGTH = 4;

const REFERENCE = /\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g;

export type ResolvedSecrets = ReadonlyMap<string, string>;

function mapStrings(value: unknown, fn: (s: string) => string, keys = false): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn, keys));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [keys ? fn(k) : k, mapStrings(v, fn, keys)]),
    );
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
 * A secret as sent, as well as written: escaped inside a JSON body or
 * percent-encoded in a URL, which is how an API that echoes the request
 * returns it.
 */
function sentForms(secret: string): string[] {
  const json = JSON.stringify(secret).slice(1, -1);
  // Escaped twice: a JSON body quoted inside another JSON string.
  const forms = new Set([secret, json, JSON.stringify(json).slice(1, -1)]);
  for (const encode of [encodeURIComponent, encodeURI]) {
    try {
      forms.add(encode(secret));
    } catch {
      // A lone surrogate can't be percent-encoded, so it isn't sent that way.
    }
  }
  return [...forms];
}

/**
 * The forms to look for, each with the label that replaces it. Longest first,
 * so a value that contains another is replaced whole. Secrets that share a
 * value get the first one's label. A label stands for itself, so redacting
 * text again keeps its labels, even when a secret's value is part of one.
 */
function labelledForms(resolved: ResolvedSecrets): [form: string, label: string][] {
  const labels = new Map<string, string>();
  for (const [name, value] of resolved) {
    if (value.length < MIN_REDACTED_LENGTH) continue;
    const label = `[secret ${name}]`;
    for (const form of [...sentForms(value), label]) {
      if (!labels.has(form)) labels.set(form, label);
    }
  }
  return [...labels].sort(([a], [b]) => b.length - a.length);
}

/**
 * Replaces each form with its label. Only the text around a match is searched
 * for the remaining forms, never the label, so labels can't nest.
 *
 * It splits rather than match one pattern of all the forms, because V8 refuses
 * a pattern as long as a large secret's encoded form, in an error that quotes it.
 */
function redactString(s: string, forms: [form: string, label: string][]): string {
  const next = forms.findIndex(([form]) => s.includes(form));
  if (next === -1) return s;
  const [form, label] = forms[next];
  const remaining = forms.slice(next + 1);
  return s
    .split(form)
    .map((part) => redactString(part, remaining))
    .join(label);
}

/**
 * Replaces every resolved secret value in a value's strings and object keys
 * with `[secret NAME]`.
 */
export function redactSecrets<T>(value: T, resolved: ResolvedSecrets): T {
  if (resolved.size === 0) return value;
  const forms = labelledForms(resolved);
  return mapStrings(value, (s) => redactString(s, forms), true) as T;
}

/** Redacts an error's message and stack in place, keeping its class. */
export function redactError(error: unknown, resolved: ResolvedSecrets): unknown {
  if (resolved.size === 0) return error;
  if (error instanceof Error) {
    const forms = labelledForms(resolved);
    error.message = redactString(error.message, forms);
    if (error.stack) error.stack = redactString(error.stack, forms);
    if (error.cause !== undefined) error.cause = redactError(error.cause, resolved);
    return error;
  }
  return redactSecrets(error, resolved);
}
