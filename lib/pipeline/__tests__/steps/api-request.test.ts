import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import net from "node:net";
import { FatalError, RetryableError } from "workflow";
import { parseRetryAfter, runApiRequest, type StepAttempt } from "../../api-request-runner";
import type { ApiRequestConfig, StepInput } from "../../types";
import { endOf } from "../end-of";

const emptyInput: StepInput = { steps: {}, trigger: {} };
const firstAttempt: StepAttempt = {
  stepId: "step_123",
  attempt: 1,
  maxAttempts: 4,
};
const lastAttempt: StepAttempt = { ...firstAttempt, attempt: 4 };
const local = { allowLocalhost: true };

let server: ReturnType<typeof Bun.serve>;
let requests = 0;
const at = (path: string) => `http://localhost:${server.port}${path}`;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      requests++;
      const url = new URL(req.url);
      if (url.pathname === "/echo") {
        return Response.json({
          method: req.method,
          contentType: req.headers.get("content-type"),
          idempotencyKey: req.headers.get("idempotency-key"),
          custom: req.headers.get("x-custom"),
          body: await req.text(),
        });
      }
      const status = url.pathname.match(/^\/status\/(\d+)$/);
      if (status) {
        return Response.json(
          { error: "nope" },
          {
            status: Number(status[1]),
            headers: url.searchParams.has("retryAfter")
              ? { "retry-after": url.searchParams.get("retryAfter")! }
              : {},
          },
        );
      }
      if (url.pathname === "/text") return new Response("plain text");
      if (url.pathname === "/big") return new Response("x".repeat(1024 * 1024 + 1));
      const levels = url.pathname.match(/^\/levels\/(\d+)$/);
      if (levels) {
        const deep = "[".repeat(Number(levels[1])) + "]".repeat(Number(levels[1]));
        return new Response(deep, { status: Number(url.searchParams.get("status") ?? 200) });
      }
      if (url.pathname === "/slow") {
        await Bun.sleep(1500);
        return new Response("late");
      }
      return new Response("missing", { status: 404 });
    },
  });
});

afterAll(() => server.stop(true));

function config(overrides: Partial<ApiRequestConfig>): ApiRequestConfig {
  return { type: "api_request", url: at("/echo"), method: "GET", ...overrides };
}

describe("runApiRequest", () => {
  test("a GET returns the status and parsed body, without a body or idempotency key", async () => {
    const result = await runApiRequest(config({}), emptyInput, firstAttempt, local);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      method: "GET",
      body: "",
      idempotencyKey: null,
    });
  });

  test("a POST sends the resolved body as JSON with the step id as idempotency key", async () => {
    const input: StepInput = {
      steps: { llm: { response: "hello" } },
      trigger: { id: 7 },
    };
    const result = await runApiRequest(
      config({
        method: "POST",
        bodyTemplate: { text: "steps.llm.response", id: "trigger.id" },
        headers: { "X-Custom": "id-${trigger.id}" },
      }),
      input,
      firstAttempt,
      local,
    );
    expect(result.body).toEqual({
      method: "POST",
      contentType: "application/json",
      idempotencyKey: "step_123",
      custom: "id-7",
      body: '{"text":"hello","id":7}',
    });
  });

  test("a body of more than 2 MB is never sent", async () => {
    requests = 0;
    const call = runApiRequest(
      config({
        method: "POST",
        bodyTemplate: { a: "trigger.long", b: "${trigger.long}, ${trigger.long}" },
      }),
      { steps: {}, trigger: { long: "x".repeat(1024 * 1024) } },
      firstAttempt,
      local,
    );

    const error = await endOf(call);

    expect(error).toBeInstanceOf(FatalError);
    expect((error as Error).message).toBe(
      "The request's body is larger than 2 MB with the run's data filled in",
    );
    expect(requests).toBe(0);
  });

  test("an answer may have 100 levels", async () => {
    const { body } = await runApiRequest(
      config({ url: at("/levels/100") }),
      emptyInput,
      firstAttempt,
      local,
    );
    expect(JSON.stringify(body)).toBe("[".repeat(100) + "]".repeat(100));
  });

  test.each([101, 100_000])("an answer with %i levels fails once", async (levels) => {
    for (const status of [200, 503]) {
      const error = await endOf(
        runApiRequest(
          config({ url: at(`/levels/${levels}?status=${status}`) }),
          emptyInput,
          firstAttempt,
          local,
        ),
      );
      expect(error).toBeInstanceOf(FatalError);
      expect((error as Error).message).toBe("The API's answer is nested more than 100 levels deep");
    }
  });

  test("a retried POST carries the same idempotency key", async () => {
    const post = config({ method: "POST", bodyTemplate: { a: 1 } });
    const first = await runApiRequest(post, emptyInput, firstAttempt, local);
    const retry = await runApiRequest(post, emptyInput, { ...firstAttempt, attempt: 2 }, local);
    expect((first.body as { idempotencyKey: string }).idempotencyKey).toBe("step_123");
    expect((retry.body as { idempotencyKey: string }).idempotencyKey).toBe("step_123");
  });

  test("keeps an idempotency key the config sets", async () => {
    const result = await runApiRequest(
      config({ method: "POST", headers: { "idempotency-key": "mine" } }),
      emptyInput,
      firstAttempt,
      local,
    );
    expect((result.body as { idempotencyKey: string }).idempotencyKey).toBe("mine");
  });

  test("returns a text body as a string", async () => {
    const result = await runApiRequest(
      config({ url: at("/text") }),
      emptyInput,
      firstAttempt,
      local,
    );
    expect(result).toEqual({ status: 200, body: "plain text" });
  });

  test("a 404 fails once without retrying, naming the status and body", async () => {
    const promise = runApiRequest(
      config({ url: at("/status/404") }),
      emptyInput,
      firstAttempt,
      local,
    );
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow('API request failed with status 404: {"error":"nope"}');
  });

  test("with failOnErrorStatus off, a 404 is output", async () => {
    const result = await runApiRequest(
      config({ url: at("/status/404"), failOnErrorStatus: false }),
      emptyInput,
      firstAttempt,
      local,
    );
    expect(result).toEqual({ status: 404, body: { error: "nope" } });
  });

  test("a 5xx is retried", async () => {
    const promise = runApiRequest(
      config({ url: at("/status/503") }),
      emptyInput,
      lastAttempt,
      local,
    );
    await expect(promise).rejects.toBeInstanceOf(RetryableError);
  });

  test("with failOnErrorStatus off, a 5xx is retried, then output on the last attempt", async () => {
    const cfg = config({ url: at("/status/503"), failOnErrorStatus: false });
    await expect(runApiRequest(cfg, emptyInput, firstAttempt, local)).rejects.toBeInstanceOf(
      RetryableError,
    );
    expect(await runApiRequest(cfg, emptyInput, lastAttempt, local)).toEqual({
      status: 503,
      body: { error: "nope" },
    });
  });

  test("a 429 is retried after its Retry-After", async () => {
    const before = Date.now();
    const error = (await runApiRequest(
      config({ url: at("/status/429?retryAfter=10") }),
      emptyInput,
      firstAttempt,
      local,
    ).catch((e) => e)) as RetryableError;
    expect(error).toBeInstanceOf(RetryableError);
    const delay = error.retryAfter.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(9_000);
    expect(delay).toBeLessThan(12_000);
  });

  test("a refused destination fails without retrying", async () => {
    const promise = runApiRequest(
      config({ url: "https://169.254.169.254/latest/meta-data" }),
      emptyInput,
      firstAttempt,
    );
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow("169.254.169.254, a private or reserved address");
  });

  test("a body over 1 MB fails without retrying", async () => {
    await expect(
      runApiRequest(config({ url: at("/big") }), emptyInput, firstAttempt, local),
    ).rejects.toBeInstanceOf(FatalError);
  });

  test("a timeout is retried", async () => {
    const promise = runApiRequest(
      config({ url: at("/slow"), timeoutMs: 1000 }),
      emptyInput,
      firstAttempt,
      local,
    );
    await expect(promise).rejects.toBeInstanceOf(RetryableError);
    await expect(promise).rejects.toThrow("Request timed out after 1s");
  });

  test("a connection error is retried", async () => {
    const closed = Bun.serve({ port: 0, fetch: () => new Response() });
    const port = closed.port;
    closed.stop(true);
    await expect(
      runApiRequest(config({ url: `http://localhost:${port}/` }), emptyInput, firstAttempt, local),
    ).rejects.toBeInstanceOf(RetryableError);
  });

  test("an answer that switches protocols is retried", async () => {
    const upgrading = net.createServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", () =>
        socket.write("HTTP/1.1 101 X\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n"),
      );
    });
    await new Promise<void>((done) => upgrading.listen(0, "localhost", done));
    const { port } = upgrading.address() as net.AddressInfo;
    const url = `http://localhost:${port}/`;
    const error = await endOf(runApiRequest(config({ url }), emptyInput, firstAttempt, local));
    upgrading.close();
    expect(error).toBeInstanceOf(RetryableError);
    expect((error as Error).message).toBe(
      "Request failed: The connection closed without a complete answer",
    );
  });

  test("a name server that never answers is retried", async () => {
    const url = "https://api.example.com/";
    const never = { timeoutMs: 200, resolve: () => new Promise<never>(() => {}) };
    const error = await endOf(runApiRequest(config({ url }), emptyInput, firstAttempt, never));
    expect(error).toBeInstanceOf(RetryableError);
    expect((error as Error).message).toBe("Request timed out after 0.2s");
  });

  test("a secret reference outside a pipeline run fails", async () => {
    await expect(
      runApiRequest(
        config({ headers: { Authorization: "Bearer {{secrets.KEY}}" } }),
        emptyInput,
        firstAttempt,
        local,
      ),
    ).rejects.toThrow("Secrets can only be resolved in a pipeline run");
  });
});

describe("runApiRequest after a redirect to another site", () => {
  // /307/401 is a 307 to the other site, which answers 401.
  let other: ReturnType<typeof Bun.serve>;
  let home: ReturnType<typeof Bun.serve>;
  const asked: Request[] = [];

  beforeAll(() => {
    other = Bun.serve({
      port: 0,
      fetch(req) {
        asked.push(req);
        return Response.json(
          { error: "no key" },
          { status: Number(new URL(req.url).pathname.slice(1)) },
        );
      },
    });
    home = Bun.serve({
      port: 0,
      fetch(req) {
        const [, status, answer] = new URL(req.url).pathname.split("/");
        const location = `http://localhost:${other.port}/${answer}`;
        return new Response(null, { status: Number(status), headers: { location } });
      },
    });
  });

  afterAll(() => {
    other.stop(true);
    home.stop(true);
  });

  const run = (path: string, overrides: Partial<ApiRequestConfig> = {}) =>
    runApiRequest(
      config({
        url: `http://localhost:${home.port}${path}`,
        headers: { "X-Api-Key": "placeholder-key" },
        ...overrides,
      }),
      emptyInput,
      lastAttempt,
      local,
    );
  const withoutHeaders = (status: number) =>
    `API request failed with status ${status}. The answer came from http://localhost:${other.port}, where a redirect led and the step's headers were not sent: {"error":"no key"}`;

  test.each([
    [401, FatalError],
    [503, RetryableError],
  ])("a %i says that the headers were not sent there", async (status, kind) => {
    const error = await run(`/302/${status}`).catch((e) => e as Error);
    expect(error).toBeInstanceOf(kind);
    expect((error as Error).message).toBe(withoutHeaders(status));
    expect(asked.at(-1)?.headers.has("x-api-key")).toBe(false);
  });

  test("a step without headers gets the plain error", async () => {
    const error = await run("/302/401", { headers: {} }).catch((e) => e as Error);
    expect((error as Error).message).toBe('API request failed with status 401: {"error":"no key"}');
  });

  test("with failOnErrorStatus off, the output is the answer alone", async () => {
    expect(await run("/302/401", { failOnErrorStatus: false })).toEqual({
      status: 401,
      body: { error: "no key" },
    });
  });

  test("a body fails once without retrying, and says which address to use", async () => {
    asked.length = 0;
    const post = run("/307/200", { method: "POST", bodyTemplate: { a: 1 } });
    await expect(post).rejects.toBeInstanceOf(FatalError);
    await expect(post).rejects.toThrow(`http://localhost:${other.port}/200`);
    expect(asked).toEqual([]);
  });
});

describe("runApiRequest with run data in the address", () => {
  const asked: string[] = [];
  let api: ReturnType<typeof Bun.serve>;

  beforeAll(() => {
    api = Bun.serve({
      port: 0,
      fetch(req) {
        asked.push(req.url.slice(new URL(req.url).origin.length));
        return Response.json({});
      },
    });
  });
  afterAll(() => api.stop(true));

  const run = (url: string, user: string, options = {}) => {
    asked.length = 0;
    return runApiRequest(
      config({ url, headers: { "X-Api-Key": "placeholder-key" } }),
      { steps: {}, trigger: { user } },
      firstAttempt,
      { ...local, ...options },
    );
  };

  test("asks the address the author wrote, with the data in its place", async () => {
    const url = `http://localhost:${api.port}/users/{{trigger.user}}/orders?page=1`;
    await run(url, "a b?page=2#c");
    expect(asked).toEqual(["/users/a%20b%3Fpage=2%23c/orders?page=1"]);
  });

  test("data that leads to another path fails once, and nothing is asked", async () => {
    const url = `http://localhost:${api.port}/users/{{trigger.user}}/orders`;
    const error = await run(url, "42/../../keys?x=").catch((e) => e);
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toStartWith("Refused trigger.user in the URL: ");
    expect(asked).toEqual([]);
  });

  test("data that leads to another host fails once, before its name is looked up", async () => {
    const names: string[] = [];
    const resolve = async (name: string) => {
      names.push(name);
      return [];
    };
    const url = "https://api.example.com${trigger.user}";
    const error = await run(url, ".other.example/v1", { resolve }).catch((e) => e);
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toStartWith("Refused trigger.user in the URL: ");
    expect(names).toEqual([]);
  });
});

describe("parseRetryAfter", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");

  test.each([
    ["10", 10_000],
    ["0", 0],
    ["Sat, 28 Nov 2026 12:00:30 GMT", 30_000],
    ["99999", 600_000],
    ["Sat, 28 Nov 2026 11:00:00 GMT", 0],
  ])("%s → %p ms", (value, ms) => {
    expect(parseRetryAfter(value, now)).toBe(ms);
  });

  test.each([undefined, "", "soon"])("%p → undefined", (value) => {
    expect(parseRetryAfter(value, now)).toBeUndefined();
  });
});
