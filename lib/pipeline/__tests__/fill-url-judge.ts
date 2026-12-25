import { domainToUnicode } from "node:url";

/** Fills a template that refers to its values as `trigger.v0`, `trigger.v1` and so on. */
export type Fill = (template: string, values: string[]) => string;

export interface Case {
  template: string;
  values: string[];
  /** For each value, a harmless one for its place. */
  words: string[];
}

/** Numbers from 0 to 1, the same ones each time for a seed. */
export function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// In these, V is a value. So are P in a port, S right after a host, and B, which
// chooses the address or its host itself.
const STARTS = ["https://", "https://", "https:/", "hTTps:\\\\", " https:///", "ht\ttps:\n//"];
const HOSTS = ["h.test", "h.test", "h.test:8443", "[::1]", "V.test", "api.V", "aVb.test", "B"];
const RARE_HOSTS = ["V-V.test", "VV.test", "V:P", "h.test:P", "h.test:8P", "h.test:P0"];
const SEGMENTS = ["V", "V", "VV", "users", "a.V", ".V", "V.", "..V", "%2V", "Ve", "aVb", "V;x"];
const PAIRS = ["q=V", "q=V", "V", "k=1", "fV=1", "V=1", "q=aVb", "q=VV", "VV"];
const ENDS = ["", "", "", "V", "#V"];

const PIECES = [
  ...[".", "..", "/", "/", "\\", "?", "#", "@", ":", "&", "=", "%", "%2", "%2e", "%2F", "%5c"],
  ...[";", "\t", "\r", "\n", " ", "\0", "a", "e", "42", "ü", "／", "。", "．", "//other.test"],
];
const BASES = [
  "h.test",
  "h.test:8443",
  "[::1]",
  "h.test/v1",
  "h.test/v1/?x=",
  "h.test/#",
  "a@h.test",
];

/** A template with one to three references, and values that try to leave their place. */
export function hostileCase(random: () => number): Case {
  const pick = (from: string[]) => from[Math.floor(random() * from.length)];
  const several = (most: number, make: () => string) =>
    Array.from({ length: Math.floor(random() * (most + 1)) }, make);

  const start = pick(STARTS);
  const site = random() < 0.1 ? "B" : start + pick(random() < 0.7 ? HOSTS : RARE_HOSTS);
  const path = several(3, () => `/${pick(SEGMENTS)}`).join("");
  const query = several(2, () => pick(PAIRS)).join("&");
  let shape = site + pick(["", "", "S", "SS"]) + path + (query && `?${query}`) + pick(ENDS);
  if (!/[VPS]/.test(shape)) shape += "/V";

  const values: string[] = [];
  const words: string[] = [];
  const scheme = shape.startsWith("B") ? "https://" : "";
  // After no host at all, a value right behind it may give one, but no later one.
  const bases = /B[SV]/.test(shape) ? BASES : [...BASES, "", "//"];
  const template = shape.replace(/[VPSB]/g, (kind) => {
    const i = values.length;
    if (i === 3) return { B: "h.test", V: "x", S: "", P: "1" }[kind]!;
    const base = pick(bases);
    values.push(kind === "B" ? scheme + base : several(4, () => pick(PIECES)).join(""));
    const site = scheme + (/^\/*$/.test(base) ? "h.test" : base);
    words.push({ B: site, V: `word${i}`, S: `/word${i}`, P: `1${i}` }[kind]!);
    return `{{trigger.v${i}}}`;
  });
  return { template, values, words };
}

interface Address {
  site: string;
  path: string;
  query: string;
}

/** Without the space at the end, which the parser drops where the address ends, or an empty query. */
const trimEnd = (part: string) => part.replace(/(?:%20|%[01][\dA-F])+$/, "").replace(/^\?$/, "");

function parse(text: string): Address | null {
  const url = URL.parse(text);
  if (!url) return null;
  const host = domainToUnicode(url.hostname) + (url.port && `:${url.port}`);
  const site = `${url.protocol}//${url.username}:${url.password}@${host}`;
  return { site, path: trimEnd(url.pathname), query: trimEnd(url.search) };
}

const encode = (text: string, characters: RegExp) => text.replace(characters, encodeURIComponent);

/** How the parser writes a text that is only text there. */
const inPath = (text: string) =>
  URL.parse(`https://h/-${encode(text, /[?#\\]/g)}-`)!.pathname.slice(2, -1);
const inQuery = (text: string, characters: RegExp) =>
  URL.parse(`https://h/?-${encode(text, characters)}-`)!.search.slice(2, -1);

/** The address `before`, with `value` in the place of `word` and nothing else changed. */
function replaced(before: Address, word: string, value: string, isRest: boolean): Address | string {
  if (before.site.includes(word)) {
    const allowed = /^\d+$/.test(word) ? /^\d*$/ : /^[\p{L}\p{M}\p{N}._-]*$/u;
    if (!allowed.test(value)) return `the host or port takes ${JSON.stringify(value)}`;
    return { ...before, site: parse(`${before.site.replace(word, value)}/`)?.site ?? "" };
  }
  if (before.path.includes(word)) {
    const head = isRest ? value.replace(/[?#][^]*/, "") : value;
    const query = isRest ? parse(`https://h/${value.slice(head.length)}`)!.query : before.query;
    const path = before.path.replace(word, () => inPath(head)) || "/";
    return { ...before, path: trimEnd(path), query };
  }
  if (before.query.includes(word)) {
    const [start, rest] = before.query.split(word);
    const isValue = start.slice(start.lastIndexOf("&") + 1).includes("=");
    const nameGoesOn = !/^(?:\/?word\d|1\d)*(?:&|$)/.test(rest);
    const characters = isValue ? /[&#]/g : nameGoesOn ? /[&#=]/g : /#/g;
    return { ...before, query: trimEnd(start + inQuery(value, characters) + rest) };
  }
  return before; // After the `#`, where nothing is sent.
}

/**
 * Puts the values, one after another, in the place of harmless words, and
 * compares what the URL parser makes of the address before and after. Says
 * "kept" if each value stays in its place, "refused" if `fill` throws, and
 * otherwise what is wrong.
 */
export function judge(fill: Fill, { template, values, words }: Case): string {
  const attempt = (filled: string[]) => {
    try {
      const text = fill(template, filled);
      return { text, address: parse(text) };
    } catch {
      return null;
    }
  };
  try {
    if (!URL.canParse(fill(template, values))) return "no address";
  } catch {
    return "refused";
  }

  for (const [i, value] of values.entries()) {
    if (value === words[i]) continue;
    const seen = value.replace(/[\t\n\r]/g, ""); // as the parser does
    const isEnd = i === values.length - 1 && template.endsWith("}}");
    // An empty value can leave its place to the next one, which then needs another word.
    const choices = words.slice(i).map((word, j) => {
      const others = [`word${i + j}`, `/word${i + j}`, `1${i + j}`];
      return j === 0 ? [word, ...others] : [word, ...others, ""];
    });
    const lists = choices.reduce<string[][]>(
      (some, next) => some.flatMap((list) => next.map((word) => [...list, word])),
      [[]],
    );
    const earlier = values.slice(0, i);
    let judged = false;
    for (const [word, ...later] of lists) {
      const before = attempt([...earlier, word, ...later]);
      const after = attempt([...earlier, value, ...later])?.address;
      if (!before?.address || !after) continue;
      // The rest of the address, such as an API's link to its next page, stands
      // after the host or a finished segment.
      const isRest =
        isEnd &&
        (before.address.path === word ||
          (/^[/?#]/.test(seen) && /[\p{L}\p{N}][\t\n\r]*$/u.test(before.text.split(word)[0])));
      const wanted = replaced(before.address, word, seen, isRest);
      if (typeof wanted === "string") return wanted;
      if (JSON.stringify(wanted) !== JSON.stringify(after)) {
        return `${JSON.stringify(after)} instead of ${JSON.stringify(wanted)}`;
      }
      judged = true;
      break;
    }
    if (!judged) return "not judged";
  }
  return "kept";
}
