/** How many escapes inside each other are undone, as for HTML in JSON in JSON. */
const MAX_LAYERS = 4;

/** One character as JSON, JavaScript, a URL or HTML can spell it. */
const ESCAPE = new RegExp(
  [
    String.raw`\\u[\da-f]{4}|\\u\{[\da-f]{1,6}\}|\\x[\da-f]{2}|\\[^]`,
    // In a URL, the one to four bytes of a character belong together.
    String.raw`%[0-7][\da-f]|%[cd][\da-f]%[89ab][\da-f]`,
    String.raw`%e[\da-f](?:%[89ab][\da-f]){2}|%f[0-7](?:%[89ab][\da-f]){3}`,
    String.raw`&(?:#\d{1,7}|#x[\da-f]{1,6}|amp|lt|gt|quot|apos);`,
  ].join("|"),
  "gi",
);

/** After a backslash, or between & and ; in HTML. */
const NAMED: Record<string, string> = {
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** The character that an escape stands for, or the escape itself when there is none. */
function characterOf(escape: string): string {
  if (escape.startsWith("%")) {
    try {
      return decodeURIComponent(escape);
    } catch {
      return escape;
    }
  }
  const number = /^(?:\\u\{?|\\x|&#x)([\da-f]+)|^&#(\d+)/i.exec(escape);
  if (number) {
    const code = number[1] ? parseInt(number[1], 16) : Number(number[2]);
    return code <= 0x10ffff ? String.fromCodePoint(code) : escape;
  }
  const name = escape.startsWith("&") ? escape.slice(1, -1).toLowerCase() : escape.slice(1);
  return NAMED[name] ?? name;
}

export interface Reading {
  text: string;
  /**
   * Where a character of `text` begins in the text as written. The index past
   * the last one gives that text's end.
   */
  placeOf: (index: number) => number;
}

function undoOneLayer({ text, placeOf }: Reading): Reading {
  // No escape is shorter than what it stands for.
  const places = new Uint32Array(text.length + 1);
  let length = 0;
  let read = 0;
  const copyUntil = (end: number) => {
    while (read < end) places[length++] = placeOf(read++);
  };
  const plain = text.replace(ESCAPE, (escape, at: number) => {
    copyUntil(at);
    const character = characterOf(escape);
    for (let i = 0; i < character.length; i++) places[length++] = placeOf(at);
    read = at + escape.length;
    return character;
  });
  copyUntil(text.length + 1);
  return { text: plain, placeOf: (index) => places[index] };
}

/** A text as it is written, then with one layer of escapes undone after the other. */
export function* readings(written: string): Generator<Reading, void> {
  let reading: Reading = { text: written, placeOf: (index) => index };
  yield reading;
  for (let layer = 0; layer < MAX_LAYERS && /[\\%&]/.test(reading.text); layer++) {
    const next = undoOneLayer(reading);
    if (next.text === reading.text) return;
    reading = next;
    yield reading;
  }
}

/** A text without its escapes. */
export function unescaped(written: string): string {
  let plain = written;
  for (const { text } of readings(written)) plain = text;
  return plain;
}
