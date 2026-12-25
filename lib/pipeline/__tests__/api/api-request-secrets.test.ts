import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { FatalError } from "workflow";
import { setupMocks, createAuthenticatedUser, type TestContext } from "./setup";

process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
await setupMocks();

const { runApiRequest } = await import("@/lib/pipeline/api-request-runner");
const { createSecret } = await import("@/lib/secrets/store");
type ApiRequestConfig = import("@/lib/pipeline/types").ApiRequestConfig;

const TOKEN = "sk-live-0123456789";
const NUMERIC = "987654321";
const attempt = { stepId: "step_1", attempt: 1, maxAttempts: 4 };
const local = { allowLocalhost: true };
let owner: TestContext;
let server: ReturnType<typeof Bun.serve>;
const received: { auth: string | null; body: string }[] = [];
/** What /reply answers with, given the sent key read as JSON. A test sets it. */
let reply: (key: Record<string, unknown>) => Record<string, unknown>;

beforeAll(async () => {
  owner = await createAuthenticatedUser();
  await createSecret(owner.organizationId, "SEARCH_KEY", TOKEN, owner.userId);
  await createSecret(owner.organizationId, "PIN", NUMERIC, owner.userId);
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const auth = req.headers.get("authorization");
      const body = await req.text();
      received.push({ auth, body });
      const url = new URL(req.url);
      if (url.pathname === "/reject") {
        return Response.json({ error: `bad token ${auth}` }, { status: 401 });
      }
      if (url.pathname === "/reject-key") {
        // The token as a JSON key, across the 500-character cut.
        const pad = "x".repeat(Number(url.searchParams.get("pad")));
        return Response.json({ [`${pad}${auth}`]: 1 }, { status: 403 });
      }
      if (url.pathname === "/reject-quoting-body") {
        return Response.json({ error: `invalid: ${body}` }, { status: 400 });
      }
      if (url.pathname === "/reject-number") {
        return new Response(`{"pin":${req.headers.get("x-pin")}}`, { status: 403 });
      }
      if (url.pathname === "/echo-number") {
        return new Response(req.headers.get("x-pin"));
      }
      if (url.pathname === "/as-number") {
        return Response.json({ pin: Number(JSON.parse(body).key) });
      }
      if (url.pathname === "/in-decimal") {
        // All the digits of the sent key: as a number, inside text and as a key.
        const pin = BigInt(JSON.parse(body).key);
        return new Response(`{"pin":${pin},"error":"unknown pin ${pin}","${pin}":true}`);
      }
      if (url.pathname === "/reply") {
        const status = Number(url.searchParams.get("status") ?? 200);
        return Response.json(reply(JSON.parse(JSON.parse(body).key)), { status });
      }
      if (url.pathname === "/reject-parsed") {
        // The sent key read as JSON, across the 500-character cut.
        const pad = "x".repeat(Number(url.searchParams.get("pad")));
        return Response.json({ pad, key: JSON.parse(JSON.parse(body).key) }, { status: 400 });
      }
      if (url.pathname.startsWith("/echo-url/")) {
        return Response.json({ url: req.url.slice(url.origin.length) });
      }
      if (url.pathname === "/echo-key") {
        return Response.json({ [auth ?? ""]: "seen" });
      }
      if (url.pathname === "/reject-long") {
        // Puts the token across the 500-character cut of the error message.
        const pad = "x".repeat(Number(url.searchParams.get("pad")));
        return new Response(`${pad}${auth}`, { status: 403 });
      }
      return Response.json({ echoedAuth: auth, echoedBody: body });
    },
  });
});

afterAll(() => server.stop(true));

function config(overrides: Partial<ApiRequestConfig>): ApiRequestConfig {
  return {
    type: "api_request",
    url: `http://localhost:${server.port}/echo`,
    method: "POST",
    headers: { Authorization: "Bearer {{secrets.SEARCH_KEY}}" },
    organizationId: owner.organizationId,
    ...overrides,
  };
}

describe("API request secrets", () => {
  test("sends the secret and redacts it from the output", async () => {
    const result = await runApiRequest(config({}), { steps: {}, trigger: {} }, attempt, local);
    expect(received.at(-1)?.auth).toBe(`Bearer ${TOKEN}`);
    expect(result.body).toEqual({
      echoedAuth: "Bearer [secret SEARCH_KEY]",
      echoedBody: "",
    });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  test("resolves secrets in the URL and body template too", async () => {
    await runApiRequest(
      config({
        url: `http://localhost:${server.port}/echo?key={{secrets.SEARCH_KEY}}`,
        bodyTemplate: { key: "{{secrets.SEARCH_KEY}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(received.at(-1)?.body).toBe(`{"key":"${TOKEN}"}`);
  });

  test.each([
    ["PHRASE", "it's a placeholder|1"],
    ["JSON_LIST", '["scorer", {"scope": "run"}]'],
    ["ENDS_IN_NEWLINE", "placeholder-9\n"],
  ])("redacts the secret %s = %p as the request's URL carries it", async (name, secret) => {
    await createSecret(owner.organizationId, name, secret, owner.userId);
    const path = (key: string) => `/echo-url/${key}/x?first=${key}&last=${key}`;
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}${path(`{{secrets.${name}}}`)}`,
        method: "GET",
        headers: {},
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(result.body).toEqual({ url: path(`[secret ${name}]`) });
  });

  test("redacts a secret whose space at the end a header drops", async () => {
    await createSecret(owner.organizationId, "SPACE_AT_END", "placeholder-8 ", owner.userId);
    const result = await runApiRequest(
      config({ headers: { Authorization: "Bearer {{secrets.SPACE_AT_END}}" } }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(received.at(-1)?.auth).toBe("Bearer placeholder-8");
    expect(result.body).toEqual({ echoedAuth: "Bearer [secret SPACE_AT_END]", echoedBody: "" });
  });

  test("redacts a secret the API echoes back escaped", async () => {
    const tricky = 'sk"live\\0123\nxyz';
    await createSecret(owner.organizationId, "TRICKY", tricky, owner.userId);
    const result = await runApiRequest(
      config({ headers: {}, bodyTemplate: { key: "{{secrets.TRICKY}}" } }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(received.at(-1)?.body).toBe(JSON.stringify({ key: tricky }));
    expect(result.body).toEqual({
      echoedAuth: null,
      echoedBody: '{"key":"[secret TRICKY]"}',
    });
  });

  test("redacts the secret from an error", async () => {
    const error = (await runApiRequest(
      config({ url: `http://localhost:${server.port}/reject` }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toContain("bad token Bearer [secret SEARCH_KEY]");
    expect(error.message).not.toContain(TOKEN);
    expect(error.stack).not.toContain(TOKEN);
  });

  test("an error labels a secret once when its value is part of the label", async () => {
    await createSecret(owner.organizationId, "WORD", "secret", owner.userId);
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject`,
        headers: { Authorization: "{{secrets.WORD}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error.message).toContain('{"error":"bad token [secret WORD]"}');
  });

  test("an error cut short keeps no part of the secret", async () => {
    // "Bearer " is 7 characters, so the token starts at 492 and crosses 500.
    const error = (await runApiRequest(
      config({ url: `http://localhost:${server.port}/reject-long?pad=485` }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).not.toContain("sk-live");
  });

  test("an error cut short keeps no part of a secret used as a key", async () => {
    // The key starts after '{"' and "Bearer ", so the token crosses 500.
    const error = (await runApiRequest(
      config({ url: `http://localhost:${server.port}/reject-key?pad=483` }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).not.toContain("sk-live");
  });

  test("an error redacts a secret the API quotes inside a string", async () => {
    await createSecret(owner.organizationId, "QUOTED", 'pw"q\\7788\nzz', owner.userId);
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject-quoting-body`,
        headers: {},
        bodyTemplate: { key: "{{secrets.QUOTED}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toContain("[secret QUOTED]");
    expect(error.message).not.toContain("7788");
  });

  test("an error redacts a secret the API returns as a number", async () => {
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject-number`,
        headers: { "X-Pin": "{{secrets.PIN}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error.message).toContain('{"pin":"[secret PIN]"}');
    expect(error.message).not.toContain(NUMERIC);
  });

  test("an error redacts a number too long to keep all its digits", async () => {
    await createSecret(owner.organizationId, "ACCOUNT", "12345678901234567890", owner.userId);
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject-number`,
        headers: { "X-Pin": "{{secrets.ACCOUNT}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error.message).toContain('{"pin":"[secret ACCOUNT]"}');
  });

  test("an error cut short keeps no part of a secret returned as an object", async () => {
    const credentials = '{"user":"scorer","password":"hunter2-0123"}';
    await createSecret(owner.organizationId, "CREDENTIALS", credentials, owner.userId);
    // The object starts at 464 of the body's text, so its password crosses 500.
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject-parsed?pad=448`,
        headers: {},
        bodyTemplate: { key: "{{secrets.CREDENTIALS}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toContain('"key":"[secret CREDENTIALS]"');
    expect(error.message).not.toContain("scorer");
  });

  test("an error cut short keeps no part of a secret spread over several values", async () => {
    await createSecret(owner.organizationId, "PINS", "471108,808000", owner.userId);
    // The first number starts at 494 of the body's text, so the second is past 500.
    reply = (pins) => ({ pad: "x".repeat(476), pins });
    const error = (await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reply?status=400`,
        headers: {},
        bodyTemplate: { key: "[{{secrets.PINS}}]" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toContain('"pins":[');
    expect(error.message).not.toContain("471");
  });

  test("redacts a secret the API returns as a number", async () => {
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}/echo-number`,
        headers: { "X-Pin": "{{secrets.PIN}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(result).toEqual({ status: 200, body: "[secret PIN]" });
  });

  test.each([
    ["PADDED", "0042", "[secret PADDED]"],
    ["ZEROS", "0000", "[secret ZEROS]"],
    ["SIGNED", "-042", "[secret SIGNED]"],
    ["WITH_NEWLINE", "0042\n", "[secret WITH_NEWLINE]"],
    ["SPACES", "    ", 0],
    ["HEX", "0x01", 1],
    ["SHORT", "042", 42],
  ])("the secret %s = %p returned as a number is saved as %p", async (name, secret, saved) => {
    await createSecret(owner.organizationId, name, secret, owner.userId);
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}/as-number`,
        headers: {},
        bodyTemplate: { key: `{{secrets.${name}}}` },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(JSON.parse(received.at(-1)!.body)).toEqual({ key: secret });
    expect(result).toEqual({ status: 200, body: { pin: saved } });
  });

  test.each([
    ["HEXADECIMAL", "0xdeadbeef", "[secret HEXADECIMAL]"],
    ["HEXADECIMAL_64_BIT", "0xab54a98ceb1f0ad2", "[secret HEXADECIMAL_64_BIT]"],
    ["OCTAL", "0o17777", "[secret OCTAL]"],
    ["BINARY", "0b1111101000", "[secret BINARY]"],
    ["HEXADECIMAL_ONE", "0x01", 1],
    ["BINARY_ONE", " 0b1", 1],
    ["BLANK", "    ", 0],
  ])("the secret %s = %p returned in decimal is saved as %p", async (name, secret, saved) => {
    await createSecret(owner.organizationId, name, secret, owner.userId);
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}/in-decimal`,
        headers: {},
        bodyTemplate: { key: `{{secrets.${name}}}` },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(JSON.parse(received.at(-1)!.body)).toEqual({ key: secret });
    expect(result.body).toEqual({ pin: saved, error: `unknown pin ${saved}`, [saved]: true });
  });

  test("the response's status stays a number, whatever the secret", async () => {
    await createSecret(owner.organizationId, "LIKE_OK", "0200", owner.userId);
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}/as-number`,
        headers: {},
        bodyTemplate: { key: "{{secrets.LIKE_OK}}" },
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(result).toEqual({ status: 200, body: { pin: "[secret LIKE_OK]" } });
  });

  test("with failOnErrorStatus off, a number in an error response is redacted too", async () => {
    const result = await runApiRequest(
      config({
        url: `http://localhost:${server.port}/reject-number`,
        headers: { "X-Pin": "{{secrets.PIN}}" },
        failOnErrorStatus: false,
      }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(result).toEqual({ status: 403, body: { pin: "[secret PIN]" } });
  });

  describe("a JSON secret that comes back parsed", () => {
    const label = "[secret SERVICE_KEY]";
    beforeAll(async () => {
      const value = '{"user":"scorer","password":"placeholder-pass-1","scopes":["run"]}';
      await createSecret(owner.organizationId, "SERVICE_KEY", value, owner.userId);
      await createSecret(owner.organizationId, "KEY_LIST", '["placeholder-1", 2]', owner.userId);
      await createSecret(owner.organizationId, "QUOTED_KEY", '"placeholder-pass-2"', owner.userId);
    });

    test.each<[string, string, typeof reply, unknown]>([
      ["SERVICE_KEY", "alone", (key) => key, label],
      [
        "SERVICE_KEY",
        "nested, its keys in another order",
        ({ user, ...rest }) => ({ data: [{ ...rest, user }], n: 1 }),
        { data: [label], n: 1 },
      ],
      [
        "SERVICE_KEY",
        "with more entries",
        (key) => ({ ...key, valid: true }),
        { user: label, password: label, scopes: label, valid: true },
      ],
      [
        "SERVICE_KEY",
        "in part",
        ({ user, scopes }) => ({ user, scopes }),
        { user: "scorer", scopes: ["run"] },
      ],
      ["KEY_LIST", "as an array", (keys) => ({ keys }), { keys: "[secret KEY_LIST]" }],
      ["QUOTED_KEY", "as a string", (key) => ({ key }), { key: "[secret QUOTED_KEY]" }],
    ])("is redacted from the output: %s %s", async (name, _where, returned, saved) => {
      reply = returned;
      for (const status of [200, 422]) {
        const result = await runApiRequest(
          config({
            url: `http://localhost:${server.port}/reply?status=${status}`,
            headers: {},
            bodyTemplate: { key: `{{secrets.${name}}}` },
            failOnErrorStatus: false,
          }),
          { steps: {}, trigger: {} },
          attempt,
          local,
        );
        expect(result).toEqual({ status, body: saved });
      }
    });
  });

  test("redacts a secret the API returns as a key", async () => {
    const result = await runApiRequest(
      config({ url: `http://localhost:${server.port}/echo-key` }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    expect(result.body).toEqual({ "Bearer [secret SEARCH_KEY]": "seen" });
  });

  describe("a redirect to another site", () => {
    const asked: string[] = [];
    let other: ReturnType<typeof Bun.serve>;
    let home: ReturnType<typeof Bun.serve>;

    beforeAll(() => {
      other = Bun.serve({
        port: 0,
        async fetch(req) {
          const headers = JSON.stringify(req.headers.toJSON());
          asked.push(`${req.method} ${req.url} ${headers} ${await req.text()}`);
          return Response.json({ ok: true });
        },
      });
      // Redirects with the status in the path, to the rest of the path.
      home = Bun.serve({
        port: 0,
        fetch(req) {
          const [, status, ...rest] = new URL(req.url).pathname.split("/");
          const location = `http://localhost:${other.port}/${rest.join("/")}`;
          return new Response(null, { status: Number(status), headers: { location } });
        },
      });
    });

    afterAll(() => {
      other.stop(true);
      home.stop(true);
    });

    beforeEach(() => {
      asked.length = 0;
    });

    const run = (path: string, overrides: Partial<ApiRequestConfig>) =>
      runApiRequest(
        config({
          url: `http://localhost:${home.port}${path}`,
          headers: { "X-Api-Key": "{{secrets.SEARCH_KEY}}", accept: "application/json" },
          ...overrides,
        }),
        { steps: {}, trigger: {} },
        attempt,
        local,
      );

    test.each([301, 302, 303, 307, 308])(
      "%i: gives it no secret from a header or the address",
      async (status) => {
        await run(`/${status}/items?key={{secrets.SEARCH_KEY}}`, { method: "GET" });
        expect(asked).toHaveLength(1);
        expect(asked[0]).toStartWith(`GET http://localhost:${other.port}/items {`);
        expect(asked[0]).toContain('"accept":"application/json"');
        expect(asked[0]).not.toContain(TOKEN);
      },
    );

    test.each([
      [301, "POST", true],
      [302, "PUT", false],
      [303, "PUT", true],
      [307, "POST", false],
      [308, "DELETE", false],
    ] as const)("%i after a %s: gives it no secret from the body", async (...c) => {
      const [status, method, follows] = c;
      const sent = run(`/${status}/items/{{secrets.SEARCH_KEY}}`, {
        method,
        bodyTemplate: { key: "{{secrets.SEARCH_KEY}}" },
      });
      if (follows) {
        expect((await sent).status).toBe(200);
        // The home site chose to put the secret into the new address.
        expect(asked[0].split(" ").slice(2).join(" ")).not.toContain(TOKEN);
      } else {
        const error = await sent.catch((e) => e as Error);
        expect(error).toBeInstanceOf(FatalError);
        expect((error as Error).message).toContain("/items/[secret SEARCH_KEY]");
        expect(asked).toEqual([]);
      }
    });
  });

  test("an unknown secret fails once with the spec's message", async () => {
    const promise = runApiRequest(
      config({ headers: { Authorization: "Bearer {{secrets.MISSING}}" } }),
      { steps: {}, trigger: {} },
      attempt,
      local,
    );
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow("Secret MISSING is not defined in this organization");
  });

  test("a reference arriving in run data is sent as text", async () => {
    await runApiRequest(
      config({ headers: {}, bodyTemplate: { q: "trigger.q" } }),
      { steps: {}, trigger: { q: "{{secrets.SEARCH_KEY}}" } },
      attempt,
      local,
    );
    expect(received.at(-1)?.body).toBe('{"q":"{{secrets.SEARCH_KEY}}"}');
  });

  test("run data can't name a secret the config loaded", async () => {
    await runApiRequest(
      config({
        bodyTemplate: {
          q: "trigger.q",
          upstream: "steps.llm.text",
          inline: "say ${trigger.q}",
        },
      }),
      {
        steps: { llm: { text: "{{ secrets.SEARCH_KEY }}" } },
        trigger: { q: "{{secrets.SEARCH_KEY}}" },
      },
      attempt,
      local,
    );
    expect(received.at(-1)?.auth).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(received.at(-1)!.body)).toEqual({
      q: "{{secrets.SEARCH_KEY}}",
      upstream: "{{ secrets.SEARCH_KEY }}",
      inline: "say {{secrets.SEARCH_KEY}}",
    });
  });

  test("a reference arriving in the address stays text there", async () => {
    const result = await runApiRequest(
      config({ url: `http://localhost:${server.port}/echo-url/{{trigger.q}}/x`, method: "GET" }),
      { steps: {}, trigger: { q: "{{secrets.SEARCH_KEY}}" } },
      attempt,
      local,
    );
    expect(received.at(-1)?.auth).toBe(`Bearer ${TOKEN}`);
    expect(result.body).toEqual({ url: "/echo-url/%7B%7Bsecrets.SEARCH_KEY%7D%7D/x" });
  });

  test("a secret in the address says where the data after it stands", async () => {
    const base = `http://localhost:${server.port}/echo-url/v1`;
    await createSecret(owner.organizationId, "BASE_URL", base, owner.userId);
    await createSecret(owner.organizationId, "USER_URL", `${base}?user=`, owner.userId);
    const run = (url: string, user: string) =>
      runApiRequest(
        config({ url, method: "GET", headers: {} }),
        { steps: {}, trigger: { user } },
        attempt,
        local,
      );
    expect((await run("{{secrets.USER_URL}}{{trigger.user}}", "42&page=1")).body).toEqual({
      url: "/echo-url/v1?user=42%26page=1",
    });
    const error = await run("{{secrets.BASE_URL}}/users/{{trigger.user}}", "..").catch((e) => e);
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toStartWith("Refused trigger.user in the URL: ");
    expect(`${error.message} ${error.stack}`).not.toContain(base);
  });

  test("a secret's value isn't read as a template", async () => {
    await createSecret(owner.organizationId, "TEMPLATE_LIKE", "abc-${trigger.q}-xyz", owner.userId);
    await runApiRequest(
      config({ headers: {}, bodyTemplate: { t: "{{secrets.TEMPLATE_LIKE}}" } }),
      { steps: {}, trigger: { q: "leak" } },
      attempt,
      local,
    );
    expect(received.at(-1)?.body).toBe('{"t":"abc-${trigger.q}-xyz"}');
  });

  test("another organization's run can't read the secret", async () => {
    const other = await createAuthenticatedUser();
    await expect(
      runApiRequest(
        config({ organizationId: other.organizationId }),
        { steps: {}, trigger: {} },
        attempt,
        local,
      ),
    ).rejects.toThrow("Secret SEARCH_KEY is not defined in this organization");
  });
});
