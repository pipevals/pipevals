import { describe, expect, test } from "bun:test";
import {
  findSecretReferences,
  redactError,
  redactSecrets,
  shieldSecretReferences,
  substituteSecrets,
} from "../references";

const resolved = new Map([
  ["SEARCH_KEY", "sk-live-123456"],
  ["SHORT", "abc"],
  ["PREFIX", "sk-live"],
]);

describe("secret references", () => {
  test("finds references in nested strings, once each", () => {
    expect(
      findSecretReferences({
        url: "https://api.example.com?key={{secrets.SEARCH_KEY}}",
        headers: { Authorization: "Bearer {{ secrets.SEARCH_KEY }}" },
        body: ["{{secrets.OTHER}}", 1, null],
      }).sort(),
    ).toEqual(["OTHER", "SEARCH_KEY"]);
  });

  test("ignores names that aren't valid secret names", () => {
    expect(findSecretReferences("{{secrets.lower}} {{secrets.}} {{steps.a.b}}")).toEqual([]);
  });

  test("substitutes resolved values and leaves other text alone", () => {
    expect(
      substituteSecrets(
        { auth: "Bearer {{secrets.SEARCH_KEY}}", n: 3, path: "{{steps.a.b}}" },
        resolved,
      ),
    ).toEqual({ auth: "Bearer sk-live-123456", n: 3, path: "{{steps.a.b}}" });
  });
});

describe("shielded references", () => {
  test("reveals only the references the shielded value wrote", () => {
    const { shielded, reveal } = shieldSecretReferences({
      auth: "Bearer {{secrets.SEARCH_KEY}}",
      q: "${trigger.q}",
    });
    expect(JSON.stringify(shielded)).not.toContain("{{secrets.");
    const filled = { ...shielded, q: "{{secrets.SEARCH_KEY}}" };
    expect(reveal(filled, resolved)).toEqual({
      auth: "Bearer sk-live-123456",
      q: "{{secrets.SEARCH_KEY}}",
    });
  });

  test("another call's placeholders stay unrevealed", () => {
    const first = shieldSecretReferences("{{secrets.SEARCH_KEY}}");
    const second = shieldSecretReferences("x");
    expect(second.reveal(first.shielded, resolved)).toBe(first.shielded);
  });
});

describe("redaction", () => {
  test("replaces values in nested output, longest first", () => {
    expect(
      redactSecrets(
        {
          echo: "Authorization: Bearer sk-live-123456",
          list: ["sk-live-123456", "sk-live only"],
          count: 5,
        },
        resolved,
      ),
    ).toEqual({
      echo: "Authorization: Bearer [secret SEARCH_KEY]",
      list: ["[secret SEARCH_KEY]", "[secret PREFIX] only"],
      count: 5,
    });
  });

  test("redacts a secret escaped in JSON or encoded in a URL", () => {
    const tricky = new Map([["TRICKY", 'p"a\\s\ns w/rd']]);
    const body = JSON.stringify({ key: tricky.get("TRICKY") });
    const url = `https://api.example.com/?key=${encodeURIComponent(tricky.get("TRICKY")!)}`;
    expect(redactSecrets({ data: body, url }, tricky)).toEqual({
      data: '{"key":"[secret TRICKY]"}',
      url: "https://api.example.com/?key=[secret TRICKY]",
    });
  });

  test("redacts a secret escaped twice", () => {
    const tricky = new Map([["TRICKY", 'p"a\\s\ns']]);
    const twice = JSON.stringify(JSON.stringify({ key: tricky.get("TRICKY") }));
    expect(redactSecrets(twice, tricky)).toBe(
      JSON.stringify(JSON.stringify({ key: "[secret TRICKY]" })),
    );
  });

  test.each([
    ["without the space around it", " placeholder-1\n", "key placeholder-1!", "key [secret S]!"],
    ["as a number prints it", "0047291", "pin 47291", "pin [secret S]"],
    ["in decimal", "0xdeadbeef", "pin 3735928559", "pin [secret S]"],
    ["with all its digits", "0xab54a98ceb1f0ad2", "pin 12345678901234567890", "pin [secret S]"],
    ["as JavaScript rounds it", "0xab54a98ceb1f0ad2", "12345678901234567000!", "[secret S]!"],
    ["as compact JSON", '{ "user": "scorer", "n": 1.0 }', '{"user":"scorer","n":1}', "[secret S]"],
    ["in a URL's path", "back\\slash [1]", "/p/back/slash%20[1]/x", "/p/[secret S]/x"],
    ["in a URL's query", '{"it\'s":[1]}', "/p?k={%22it%27s%22:[1]}", "/p?k=[secret S]"],
    ["in a URL's path and query, split at its ?", "a^b?it's", "/p/a%5Eb?it%27s", "/p/[secret S]"],
    [
      "that is the whole URL",
      "https://Hook.test?k=1",
      "from https://hook.test/?k=1",
      "from [secret S]",
    ],
    [
      "as PHP writes JSON",
      "pass/word",
      String.raw`{"at":"\/p","k":"pass\/word"}`,
      String.raw`{"at":"\/p","k":"[secret S]"}`,
    ],
    ["as Go writes JSON", "pass<word&1", String.raw`"pass\u003cword\u00261"`, '"[secret S]"'],
    ["as Java writes JSON", "cGFzcw==", String.raw`"cGFzcw\u003d\u003d"`, '"[secret S]"'],
    [
      "as JavaScript may write it",
      "pass'word/1",
      String.raw`'pass\'word\x2F\u{31}'`,
      "'[secret S]'",
    ],
    [
      "as a page in HTML writes it",
      `pass&word'"1`,
      "<b>pass&#x26;word&#39;&quot;1</b> &amp; more",
      "<b>[secret S]</b> &amp; more",
    ],
    [
      "percent-encoded in small letters",
      "pass/wörd=😀",
      "/p?a=%2f&k=pass%2fw%c3%b6rd%3d%f0%9f%98%80&n=1",
      "/p?a=%2f&k=[secret S]&n=1",
    ],
    ["as a form sends it", "pass word+1", "a=b+c&k=pass+word%2B1&n=1", "a=b+c&k=[secret S]&n=1"],
    [
      "in HTML, in JSON, in JSON",
      "pass&word/1",
      String.raw`"{\"k\":\"pass\\u0026amp;word\\\/1\"}"`,
      String.raw`"{\"k\":\"[secret S]\"}"`,
    ],
    ["that looks encoded itself", "pass%2Fword&1", "k: pass%2Fword&amp;1", "k: [secret S]"],
    ["that the API decoded", "pass%2Fword%201", "k: pass/word 1", "k: [secret S]"],
    ["with a plus sign read as a space", "cGFz+cw==", "k: cGFz cw==", "k: [secret S]"],
    [
      "with the signs that Markdown escapes",
      "pass_word*1",
      String.raw`k: pass\_word\*1`,
      "k: [secret S]",
    ],
    ["that ends in a backslash", "pass&word\\", "<b>pass&amp;word\\</b>", "<b>[secret S]\\</b>"],
  ])("redacts a secret %s", (_how, secret, text, redacted) => {
    expect(redactSecrets(text, new Map([["S", secret]]))).toBe(redacted);
  });

  test("replaces a secret whole when another one is part of it", () => {
    const both = new Map([
      ["PART", "word"],
      ["WHOLE", "pass/word/1"],
    ]);
    expect(redactSecrets(String.raw`pass\/word\/1, word`, both)).toBe(
      "[secret WHOLE], [secret PART]",
    );
  });

  test("leaves nothing of two secrets that overlap", () => {
    const both = new Map([
      ["FIRST", "one-two"],
      ["SECOND", "two-three"],
    ]);
    expect(redactSecrets("one-two-three", both)).toBe("[secret SECOND]");
  });

  test("ends on a text escaped many times over", () => {
    const text = `%${"25".repeat(500_000)}41`;
    expect(redactSecrets(text, resolved)).toBe(text);
  });

  test.each([
    ["a number that prints shorter", "0042", "42 items, pin 042"],
    ["a hexadecimal number in decimal", "0x3e7", "999 items"],
    ["the text left without the space around it", " abc ", "abcd"],
    ["the number in the quotes", '"1e9"', "1000000000"],
    ["a path that folds away", "ab/../abc", "abcd"],
  ])("leaves %s when it is under 4 characters", (_what, secret, text) => {
    expect(redactSecrets(text, new Map([["S", secret]]))).toBe(text);
  });

  test("secrets that share a value found in their names label it once", () => {
    const shared = new Map(Array.from({ length: 12 }, (_, i) => [`TOKEN_TOKEN_${i}`, "TOKEN"]));
    const label = "[secret TOKEN_TOKEN_0]";
    expect(redactSecrets("TOKEN", shared)).toHaveLength(label.length);
    expect(redactSecrets("TOKEN ".repeat(1000), shared)).toBe(`${label} `.repeat(1000));
  });

  test("redacting again leaves the labels as they are", () => {
    const inLabels = new Map([
      ["API_KEY", "secret"],
      ["OTHER", "API_"],
    ]);
    const once = redactSecrets({ echo: "a secret, API_" }, inLabels);
    expect(once).toEqual({ echo: "a [secret API_KEY], [secret OTHER]" });
    expect(redactSecrets(once, inLabels)).toEqual(once);
  });

  test("redacts object keys too", () => {
    expect(redactSecrets<unknown>({ "sk-live-123456": 1 }, resolved)).toEqual({
      "[secret SEARCH_KEY]": 1,
    });
  });

  test("leaves values shorter than 4 characters", () => {
    expect(redactSecrets("abc abcd", resolved)).toBe("abc abcd");
  });

  test("redacts a number that is a secret, not one that only contains its digits", () => {
    const value = { pin: 4729, list: [4729, 47290], at: 1734729000, score: 0.4729 };
    expect(redactSecrets<unknown>(value, new Map([["PIN", "4729"]]))).toEqual({
      pin: "[secret PIN]",
      list: ["[secret PIN]", 47290],
      at: 1734729000,
      score: 0.4729,
    });
  });

  test.each([
    ["digits past 2^53", "12345678901234567890", "12345678901234567890"],
    ["leading zeros", "0047291", "47291"],
    ["leading zeros and few digits", "0042", "42"],
    ["only zeros", "0000", "0"],
    ["trailing zeros", "4729.50", "4729.5"],
    ["a plus sign", "+15550123456", "15550123456"],
    ["a minus sign", "-007", "-7"],
    ["no digit before the point", ".500", "0.5"],
    ["an exponent", "1e21", "1000000000000000000000"],
    ["space around it", " 42\n", "42"],
    ["hexadecimal digits", "0xdeadbeef", "3735928559"],
    ["hexadecimal digits past 2^53", "0xab54a98ceb1f0ad2", "12345678901234567890"],
    ["octal digits", "0o17777", "8191"],
    ["binary digits", "0b1111101000", "1000"],
  ])("redacts a secret with %s that comes back as a number", (_name, secret, returned) => {
    expect(redactSecrets(JSON.parse(`[${returned}]`), new Map([["PIN", secret]]))).toEqual([
      "[secret PIN]",
    ]);
  });

  test.each([
    ["042", 42],
    ["1e5", 100000],
    ["    ", 0],
    ["0x01", 1],
    [" 0b1", 1],
    ["0x3e7", 999],
  ])("%p is too short, blank or short in decimal, so the number %p stays", (secret, number) => {
    expect(redactSecrets(number, new Map([["PIN", secret]]))).toBe(number);
  });

  describe("a secret that is JSON and comes back parsed", () => {
    const client = { id: "scorer", key: "placeholder-pass-1" };
    const secret = { client, scopes: ["read", "run"], ttl: 60 };
    const resolved = new Map([["CREDS", JSON.stringify(secret, null, 2)]]);
    const label = "[secret CREDS]";

    test.each<[string, unknown, unknown]>([
      ["alone", secret, label],
      [
        "nested, its keys in another order",
        { data: [{ ttl: 60, scopes: ["read", "run"], client: { key: client.key, id: "scorer" } }] },
        { data: [label] },
      ],
      [
        "with more entries",
        { ...secret, region: "eu", tries: 60 },
        { client: label, scopes: label, ttl: label, region: "eu", tries: 60 },
      ],
      [
        "with more entries in an object inside it",
        { ok: true, ...secret, client: { ...client, name: "Scorer" } },
        { ok: true, client: label, scopes: label, ttl: label },
      ],
    ])("becomes its label %s", (_where, returned, saved) => {
      const once = redactSecrets(returned, resolved);
      expect(once).toEqual(saved);
      expect(redactSecrets(once, resolved)).toEqual(saved);
    });

    test.each<[string, unknown]>([
      ["only some of its entries", { client, ttl: 60 }],
      ["another value in one entry", { ...secret, ttl: 61 }],
      ["another value in an object inside it", { ...secret, client: { ...client, key: "other" } }],
      ["another order in a list", { ...secret, scopes: ["run", "read"] }],
      ["a longer list", { ...secret, scopes: ["read", "run", "write"] }],
    ])("stays as it is with %s", (_what, returned) => {
      expect(redactSecrets(returned, resolved)).toEqual(returned);
    });

    test("as an array, becomes its label only when the arrays are equal", () => {
      const keys = new Map([["KEYS", '["placeholder-1", {"key": "placeholder-2"}]']]);
      const parsed = JSON.parse(keys.get("KEYS")!);
      expect(redactSecrets({ keys: parsed }, keys)).toEqual({ keys: "[secret KEYS]" });
      const others = [[...parsed].reverse(), [...parsed, 1], parsed.slice(0, 1), { ...parsed }];
      expect(redactSecrets(others, keys)).toEqual(others);
    });

    test("as a quoted string, is also the text inside the quotes", () => {
      const quoted = new Map([
        ["QUOTED", JSON.stringify('pw"q-7788')],
        ["SHORT", '"abc"'],
      ]);
      const returned = { key: 'Bearer pw"q-7788', short: "abc", quoted: '"abc"' };
      expect(redactSecrets(returned, quoted)).toEqual({
        key: "Bearer [secret QUOTED]",
        short: "abc",
        quoted: "[secret SHORT]",
      });
    });

    test.each(["true", "null", "false", "{  }", "[  ]", "[{}]"])("hides nothing as %s", (text) => {
      const returned = [true, null, false, {}, [], { a: {} }, [{ a: 1 }]];
      expect(redactSecrets(returned, new Map([["S", text]]))).toEqual(returned);
    });

    test("two of them in one object each hide their entries", () => {
      const two = new Map([
        ["LOGIN", '{"user":"scorer","password":"placeholder-1"}'],
        ["HOST", '{"user":"scorer","host":"placeholder-2"}'],
      ]);
      const returned = { host: "placeholder-2", password: "placeholder-1", user: "scorer", n: 1 };
      expect(redactSecrets<unknown>(returned, two)).toEqual({
        host: "[secret HOST]",
        password: "[secret LOGIN]",
        user: "[secret LOGIN]",
        n: 1,
      });
    });

    test("is found in a body of 1 MB", () => {
      const row = { id: 1, client: { id: "scorer", key: "other" }, scopes: ["read"], text: "x" };
      const body = { rows: Array.from({ length: 13_000 }, () => row), last: secret };
      expect(JSON.stringify(body).length).toBeGreaterThan(1_000_000);
      expect(redactSecrets<unknown>(body, resolved)).toEqual({ rows: body.rows, last: label });
    });
  });

  test("redacts an error's message, stack and cause in place", () => {
    class CustomError extends Error {}
    const cause = new Error("upstream said sk-live-123456");
    const error = new CustomError("failed with sk-live-123456", { cause });
    const result = redactError(error, resolved);
    expect(result).toBe(error);
    expect(result).toBeInstanceOf(CustomError);
    expect(error.message).toBe("failed with [secret SEARCH_KEY]");
    expect(error.stack).not.toContain("sk-live-123456");
    expect((error.cause as Error).message).toBe("upstream said [secret SEARCH_KEY]");
  });
});
