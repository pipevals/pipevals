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
  ])("leaves numbers when %p is shorter than 4 characters or isn't a decimal", (secret, number) => {
    expect(redactSecrets(number, new Map([["PIN", secret]]))).toBe(number);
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
