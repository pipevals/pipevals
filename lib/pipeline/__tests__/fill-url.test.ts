import { describe, expect, test } from "bun:test";
import { DotPathError } from "@pipevals/workflow-walker";
import { FatalError } from "workflow";
import { fillUrl } from "../fill-url";
import { hostileCase, judge, randomFrom } from "./fill-url-judge";

const fill = (template: string, trigger: Record<string, unknown>) =>
  fillUrl(template, { steps: { a: { text: "answer" } }, trigger }, (text) => text);

/** The address that is asked, as the URL parser reads it. */
const asked = (template: string, value: unknown) => new URL(fill(template, { v: value })).href;

function refusal(template: string, value: unknown): unknown {
  try {
    return fill(template, { v: value });
  } catch (error) {
    return error;
  }
}

describe("a value filled into an address stays in its place", () => {
  test.each([
    [
      "the path",
      "https://h.test/users/{{trigger.v}}/orders",
      "a b?c#d\\e",
      "/users/a%20b%3Fc%23d%5Ce/orders",
    ],
    [
      "the path, with more segments",
      "https://h.test/{{trigger.v}}/x",
      "a/b//c%2Fd",
      "/a/b//c%2Fd/x",
    ],
    [
      "the path, with dots that are no segment",
      "https://h.test/{{trigger.v}}/x",
      "a..b/...",
      "/a..b/.../x",
    ],
    ["the path, after a line end", "https://h.test/{{trigger.v}}/x", "42\n", "/42/x"],
    [
      "the end of the path",
      "https://h.test/users/{{trigger.v}}",
      "42?page=1",
      "/users/42%3Fpage=1",
    ],
    [
      "a query's value",
      "https://h.test/?q={{trigger.v}}&k=1",
      "a&k=2#b?c=d",
      "/?q=a%26k=2%23b?c=d&k=1",
    ],
    ["a query's name", "https://h.test/?f_{{trigger.v}}=1", "a=2&b#", "/?f_a%3D2%26b%23=1"],
    ["the query", "https://h.test/?{{trigger.v}}&k=1", "a=1&b=2#c", "/?a=1&b=2%23c&k=1"],
    [
      "the end of the query",
      "https://h.test/?k=1&l=2&{{trigger.v}}",
      "a=1&b=2",
      "/?k=1&l=2&a=1&b=2",
    ],
    ["the fragment", "https://h.test/#{{trigger.v}}", "a?b&c#d", "/#a?b&c#d"],
  ])("%s", (_where, template, value, address) => {
    expect(asked(template, value)).toBe(`https://h.test${address}`);
  });

  test.each([
    ["https://{{trigger.v}}.example.com/x", "eu-1.my_team", "https://eu-1.my_team.example.com/x"],
    ["https://{{trigger.v}}.example.com/x", "münchen", "https://xn--mnchen-3ya.example.com/x"],
    ["https://{{trigger.v}}.example.com/x", "eu-1\n", "https://eu-1.example.com/x"],
    ["https://api.{{trigger.v}}", "example.org", "https://api.example.org/"],
    ["https://{{trigger.v}}:8443/x", "example.org", "https://example.org:8443/x"],
    ["https://h.test:{{trigger.v}}/x", 8443, "https://h.test:8443/x"],
    ["http{{trigger.v}}://h.test/x", "s", "https://h.test/x"],
  ])("in part of the host of %s", (template, value, address) => {
    expect(asked(template, value)).toBe(address);
  });

  // An API's link to its next page, for example.
  test.each([
    ["https://h.test{{trigger.v}}", "/items?page=2&n=5#x", "https://h.test/items?page=2&n=5#x"],
    ["https://h.test{{trigger.v}}", "?page=2", "https://h.test/?page=2"],
    ["https://h.test{{trigger.v}}", "", "https://h.test/"],
    ["https://h.test:3000{{trigger.v}}", "/items?page=2", "https://h.test:3000/items?page=2"],
    ["https://h.test/v1{{trigger.v}}", "/items?page=2", "https://h.test/v1/items?page=2"],
    ["https://h.test/items{{trigger.v}}", "?page=2#x", "https://h.test/items?page=2#x"],
    ["https://h.test/items{{trigger.v}}", "#x?y", "https://h.test/items#x?y"],
    ["https://h.test{{trigger.v}}", "/a\\b?c\\d", "https://h.test/a%5Cb?c\\d"],
    ["https://h.test{{trigger.v}}/x", "/items?page=2", "https://h.test/items%3Fpage=2/x"],
    ["https://h.test/items{{trigger.v}}/x", "?page=2", "https://h.test/items%3Fpage=2/x"],
    ["https://h.test/users/{{trigger.v}}", "/42?a=1", "https://h.test/users//42%3Fa=1"],
    ["https://h.test/users/{{trigger.v}}", "?a=1", "https://h.test/users/%3Fa=1"],
    ["https://h.test/item-{{trigger.v}}", "/42?a=1", "https://h.test/item-/42%3Fa=1"],
    ["https://h.test/item-{{trigger.v}}", "#x", "https://h.test/item-%23x"],
  ])("as the rest of the address %s", (template, value, address) => {
    expect(asked(template, value)).toBe(address);
  });

  test.each([
    ["steps.a.url"],
    ["{{steps.a.url}}"],
    ["{{steps.a.url}}/x?y=1"],
    ["https://{{steps.a.url}}/v1"],
    ["https://{{steps.a.url}}"],
    [" https:\\\\{{steps.a.url}}?x"],
    ["https://{{steps.a.url}}\\v1"],
  ])("%s lets the data choose, whatever it is", (template) => {
    for (const url of ["https://a.test/b/../c?d=1#e", "u@b.test:1/../x?y#z", "//c.test", 7]) {
      const filled = fillUrl(template, { steps: { a: { url } }, trigger: {} }, (text) => text);
      expect(filled).toBe(template.replace(/\{\{steps\.a\.url\}\}|^steps\.a\.url$/, String(url)));
    }
  });

  test("an empty value can leave the host to the next one", () => {
    const template = "{{trigger.scheme}}//{{trigger.sub}}{{trigger.domain}}/x";
    const values = { scheme: "https:", sub: "", domain: "h.test" };
    expect(fill(template, values)).toBe("https://h.test/x");
  });
});

describe("a value that would leave its place is refused", () => {
  const host = 'it would change the host. Only letters, digits, ".", "-" and "_" can stand there';
  const port = "it would change the port. Only digits can stand there";
  const afterHost = 'it would change the host. After the host it has to begin with "/"';
  const noHost = "it would leave no host";
  const path = 'it would lead to another path. A part between slashes can\'t be "." or ".."';

  test.each([
    ["https://{{trigger.v}}.example.com/", "other.test/", host],
    ["https://{{trigger.v}}.example.com/", "other.test\\", host],
    ["https://{{trigger.v}}.example.com/", "other.test?", host],
    ["https://{{trigger.v}}.example.com/", "other.test#", host],
    ["https://{{trigger.v}}.example.com/", "me@other", host],
    ["https://{{trigger.v}}.example.com/", "other。test／", host],
    ["https://api.{{trigger.v}}/", "example.org:81", host],
    ["https://{{trigger.v}}:8443/", "other.test/", host],
    ["https:\\/{{trigger.v}}.example.com/", "other.test/", host],
    ["{{trigger.none}}https://api{{trigger.v}}.example.com/", "x/", host],
    ["http{{trigger.v}}://h.test/", "s://other.test/", "it would change the scheme"],
    ["https://{{trigger.v}}/other.test/x", "", noHost],
    ["https:/{{trigger.v}}\n\\other.test/x", "/\\\t", noHost],
    ["{{trigger.v}}/other.test/x", "https://", noHost],
    ["https://h.test:{{trigger.v}}/", "443/x", port],
    ["https://h.test:{{trigger.v}}/", "", null],
    ["https://h.test:8{{trigger.v}}0/", ".other", port],
    ["https://h.test{{trigger.v}}", ".other.test/v1", afterHost],
    ["https://h.test{{trigger.v}}", "@other.test/", afterHost],
    ["https://h.test{{trigger.v}}", "\\v1", afterHost],
    ["https://h.test{{trigger.v}}/x", "?y=", afterHost],
    ["https://h.test{{trigger.v}}:8443/x", "/", afterHost],
    ["https://h.test:3000{{trigger.v}}", "0/x", afterHost],
    ["https://h.test/users/{{trigger.v}}/orders", "42/../../keys?x=", path],
    ["https://h.test/users/{{trigger.v}}/orders", "..", path],
    ["https://h.test/users/{{trigger.v}}/orders", ".", path],
    ["https://h.test/users/{{trigger.v}}/orders", "%2E%2e", path],
    ["https://h.test/users/{{trigger.v}}/orders", "a\\..\\b", path],
    ["https://h.test/users/{{trigger.v}}/orders", "a%2F..%2f..", path],
    ["https://h.test/users/{{trigger.v}}/orders", "..;x/a", path],
    ["https://h.test/users/{{trigger.v}}/orders", ".\n.", path],
    ["https://h.test/users/.{{trigger.v}}/orders", ".", path],
    ["https://h.test/users/.{{trigger.v}}/orders", "", path],
    ["https://h.test/users/%2{{trigger.v}}./orders", "e", path],
    ["https://h.test/users/{{trigger.v}}../orders", "a/", path],
    ["https://h.test/users/{{trigger.v}}", ".. \0", path],
    ["https://h.test{{trigger.v}}", "/v1/../keys?x", path],
    ["https://h.test/users{{trigger.v}}", "/..", path],
  ])("%s with %j", (template, value, reason) => {
    const error = refusal(template.replace("{{trigger.none}}", ""), value);
    if (reason === null) return expect(error).toBe(template.replace("{{trigger.v}}", ""));
    expect(error).toBeInstanceOf(FatalError);
    expect((error as Error).message).toBe(`Refused trigger.v in the URL: ${reason}`);
  });

  test("also when only two values together make it", () => {
    const both = "https://h.test/users/{{trigger.a}}${trigger.b}/orders";
    expect(fill(both, { a: ".", b: "x" })).toBe("https://h.test/users/.x/orders");
    expect(() => fill(both, { a: ".", b: "." })).toThrow("Refused trigger.a in the URL");
  });
});

describe("fillUrl", () => {
  test("where a value stands follows from the values before it", () => {
    const template = "https://{{trigger.host}}{{trigger.path}}/x{{trigger.query}}";
    const filled = (host: string, path: string, query: string) =>
      fill(template, { host, path, query });
    expect(filled("h.test", "/a?b", "?c")).toBe("https://h.test/a%3Fb/x?c");
    expect(filled("h.test/?u=", "/a?b&c", "&d")).toBe("https://h.test/?u=/a?b%26c/x%26d");
    expect(() => filled("h.test", ".other.test", "")).toThrow("Refused trigger.path");
    expect(filled("h.", "test", "")).toBe("https://h.test/x");
  });

  test("the author's own text stays as it is", () => {
    const template = " HTTPS:\\\\h.test\\a/../b/{{trigger.v}}/%2e/\tc?x=\n#y ";
    expect(fill(template, { v: "1" })).toBe(template.replace("{{trigger.v}}", "1"));
  });

  test.each([
    ["${trigger.my key}", "k"],
    ["{{trigger.list[1].n}}", "2"],
    ['{{trigger.keys["a.b"]}}', "dots"],
    ["{{trigger.yes}}", "true"],
    ["${trigger.none}", "null"],
    ["{{steps.a.text}}", "answer"],
    ["{{ trigger.yes }}", "{{ trigger.yes }}"],
    ["$trigger.yes", "$trigger.yes"],
    ["trigger.yes", "trigger.yes"],
  ])("reads %s as the other templates do", (reference, text) => {
    const keys = { "a.b": "dots" };
    const trigger = { "my key": "k", list: [1, { n: 2 }], yes: true, none: null, keys };
    expect(fill(`https://h.test/${reference}/x`, trigger)).toBe(`https://h.test/${text}/x`);
  });

  test("fails on a reference to nothing, and takes an address that is no text", () => {
    expect(() => fill("https://h.test/{{trigger.missing}}", {})).toThrow(DotPathError);
    expect(fill("h.test/{{trigger.v}}", { v: "10:30?" })).toBe("h.test/10:30?");
    expect(fillUrl(undefined, {}, (text) => text)).toBe("undefined");
  });

  test("takes 1,000 references and 1,000,000 characters, but not more", () => {
    const tooLong =
      "The URL is too long: it can have up to 1,000 references and 1,000,000 characters";
    const many = (count: number) => `https://h.test/${"{{trigger.v}}".repeat(count)}`;
    expect(fill(many(1000), { v: "a" })).toHaveLength(1015);
    expect(() => fill(many(1001), { v: "a" })).toThrow(new FatalError(tooLong));
    const long = (count: number) =>
      fill("https://h.test/{{trigger.v}}/x", { v: "a".repeat(count) });
    expect(long(999_983)).toHaveLength(1_000_000);
    expect(() => long(999_984)).toThrow(new FatalError(tooLong));
    expect(() => fill("{{trigger.v}}{{trigger.v}}", { v: "a".repeat(500_001) })).toThrow(tooLong);
  });

  test("a secret's text counts for the values after it", () => {
    const secrets: Record<string, string> = {
      BASE: "https://h.test/v1?key=k&user=",
      HOST: "https://h",
      REST: ".test/{{trigger.v}}?a=1",
      PATH: "/v1",
    };
    const filled = (template: string, v: string) =>
      fillUrl(template, { steps: {}, trigger: { v } }, (text) =>
        text.replace(/<(\w+)>/g, (_, name: string) => secrets[name]),
      );
    expect(filled("<BASE>{{trigger.v}}", "a&b")).toBe("https://h.test/v1?key=k&user=a%26b");
    expect(filled("<HOST>{{trigger.v}}<REST>", "2")).toBe("https://h2.test/{{trigger.v}}?a=1");
    expect(() => filled("<HOST>{{trigger.v}}<REST>", "/x")).toThrow("change the host");
    expect(filled("https://{{trigger.v}}<PATH>", "h.test:81")).toBe("https://h.test:81/v1");
    expect(filled("https://h.test/{{trigger.v}}", "<BASE>")).toBe("https://h.test/<BASE>");
  });

  test("no value leaves its place, in 3,000 random templates", () => {
    const random = randomFrom(20261225);
    const verdicts: Record<string, number> = {};
    for (let i = 0; i < 3000; i++) {
      const hostile = hostileCase(random);
      const verdict = judge(
        (template, values) =>
          fill(template, Object.fromEntries(values.map((value, j) => [`v${j}`, value]))),
        hostile,
      );
      if (!["kept", "refused", "no address", "not judged"].includes(verdict)) {
        throw new Error(`${JSON.stringify(hostile)}: ${verdict}`);
      }
      verdicts[verdict] = (verdicts[verdict] ?? 0) + 1;
    }
    expect(verdicts.kept).toBeGreaterThan(500);
  });
});
