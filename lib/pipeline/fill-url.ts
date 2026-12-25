import { FatalError } from "workflow";
import { resolveDotPath, resolveTemplate } from "@pipevals/workflow-walker";

/**
 * An address as the URL parser reads it: its host with the port, its path, its
 * query and its fragment. `\` counts as `/`, and any number of them can follow
 * the scheme.
 */
const ADDRESS = /^[\0- ]*[a-z][a-z\d+.-]*:[/\\]*([^/\\?#]*)([^?#]*)(\??[^#]*)([^]*)$/i;
/** An address without a host so far: the URL parser drops any `/` that follows. */
const NO_HOST = /^[\0- ]*[a-z][a-z\d+.-]*:[/\\]+$/i;
const BLANK = /^[\0- ]*$/;
const HOST_ENDS = /^(?:[/\\?#]|$)/;

/**
 * A segment of a path that leads to another one. The URL parser resolves it, or
 * else the server may, after decoding the path or dropping what follows a `;`.
 */
const DOT_SEGMENT = /(?<=[/\\]|%2f|%5c)(?:\.|%2e){1,2}(?=[/\\;]|%2f|%5c|[\0- ]*$)/gi;

/** A text without the tabs and line ends that the URL parser drops. */
const read = (text: string) => text.replace(/[\t\n\r]/g, "");

const encode = (text: string, characters: RegExp) => text.replace(characters, encodeURIComponent);

const refused = (reference: string, reason: string) =>
  new FatalError(`Refused ${reference} in the URL: ${reason}`);

/** The author's own texts in a template, and the references between them. */
function split(template: unknown): { texts: string[]; references: string[] } {
  const mark = crypto.randomUUID();
  const references: string[] = [];
  // The walker looks a reference up as one key where there is such a key, and
  // here there is any.
  const context = new Proxy<Record<string, unknown>>(
    {},
    {
      has: () => true,
      get: (_, reference) => {
        references.push(String(reference));
        return mark;
      },
    },
  );
  return { texts: String(resolveTemplate(template, context)).split(mark), references };
}

/** Why a value can't stand in the host or its port, between the `host` so far and `after`. */
function hostProblem(value: string, host: string, after: string, isEnd: boolean) {
  const hostEnds = HOST_ENDS.test(after);
  const isPort = /:\d*$/.test(host) && /^\d*(?:[/\\?#]|$)/.test(after);
  if (isPort && (host.endsWith(":") || !hostEnds)) {
    return !/^\d*$/.test(value) && "it would change the port. Only digits can stand there";
  }
  const isPart = !host || /[._@-]$/.test(host) || !(hostEnds || after.startsWith(":"));
  if (isPart) {
    return (
      !/^[\p{L}\p{M}\p{N}._-]*$/u.test(value) &&
      'it would change the host. Only letters, digits, ".", "-" and "_" can stand there'
    );
  }
  const follows = (hostEnds && value.startsWith("/")) || (isEnd && /^[?#]/.test(value));
  return value && !follows && 'it would change the host. After the host it has to begin with "/"';
}

/**
 * What a value becomes between the text `before` and `after` it. Undefined where
 * the author lets it choose the address or its host: it may be anything there.
 */
function place(
  reference: string,
  value: string,
  before: string,
  after: string,
  isEnd: boolean,
): string | undefined {
  if (BLANK.test(before)) return undefined;
  const address = ADDRESS.exec(before);
  if (!address) {
    if (ADDRESS.test(before + value)) throw refused(reference, "it would change the scheme");
    return value;
  }
  const [, host, path, query, fragment] = address;
  if (fragment) return value;
  if (query) {
    const pair = query.slice(query.lastIndexOf("&") + 1);
    const nameGoesOn = !/^(?:[&#]|$)/.test(after);
    return encode(value, pair.includes("=") ? /[&#]/g : nameGoesOn ? /[&#=]/g : /#/g);
  }
  if (!path) {
    if (!host && HOST_ENDS.test(after)) return undefined;
    const problem = hostProblem(value, host, after, isEnd);
    if (problem) throw refused(reference, problem);
  }
  // At the end, after a host or a finished segment, it can be the rest of the
  // address, like an API's link to its next page. That may bring its own query.
  if (isEnd && (!path || (/^[/?#]/.test(value) && /[\p{L}\p{N}]$/u.test(path)))) {
    return value.replace(/^[^?#]*/, (start) => encode(start, /\\/g));
  }
  return encode(value, /[?#\\]/g);
}

/**
 * Fills an address from run data. A value stays in the place where the author
 * wrote its reference: it can't change the host, leave the path or add to the
 * query. Where the address begins with a value, or a value is its whole host,
 * the author lets the data choose, and it may be anything.
 *
 * `reveal` fills in the secrets, only in the author's own text.
 */
export function fillUrl(
  template: unknown,
  context: Record<string, unknown>,
  reveal: (text: string) => string,
): string {
  const { texts, references } = split(template);
  const own = texts.map((text) => reveal(text));
  const placed: { reference: string; start: number; end: number }[] = [];
  let url = own[0];
  for (const [i, reference] of references.entries()) {
    const value = read(String(resolveDotPath(context, reference)));
    const before = read(url);
    const rest = read(own.slice(i + 1).join(""));
    // Each value is placed by reading the whole address, so that can't be endless.
    if (references.length > 1_000 || before.length + value.length + rest.length > 1_000_000) {
      throw new FatalError(
        "The URL is too long: it can have up to 1,000 references and 1,000,000 characters",
      );
    }
    const after = BLANK.test(rest) ? "" : rest;
    const isEnd = i === references.length - 1 && after === "";
    const text = place(reference, value, before, after, isEnd);
    if (text !== undefined) {
      placed.push({ reference, start: before.length, end: before.length + text.length });
    }
    if (NO_HOST.test(before + (text ?? value)) && /^[/\\]/.test(read(own[i + 1]))) {
      throw refused(reference, "it would leave no host");
    }
    url += (text ?? value) + own[i + 1];
  }

  const [beforeQuery] = /^[^?#]*/.exec(read(url))!;
  for (const { 0: dots, index } of beforeQuery.matchAll(DOT_SEGMENT)) {
    const by = placed.find(({ start, end }) => start <= index + dots.length && end >= index);
    if (!by) continue;
    throw refused(
      by.reference,
      'it would lead to another path. A part between slashes can\'t be "." or ".."',
    );
  }
  return url;
}
