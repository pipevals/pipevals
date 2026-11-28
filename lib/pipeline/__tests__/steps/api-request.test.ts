import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FatalError, RetryableError } from "workflow";
import {
  parseRetryAfter,
  runApiRequest,
  type StepAttempt,
} from "../../api-request-runner";
import type { ApiRequestConfig, StepInput } from "../../types";

const emptyInput: StepInput = { steps: {}, trigger: {} };
const firstAttempt: StepAttempt = {
  stepId: "step_123",
  attempt: 1,
  maxAttempts: 4,
};
const lastAttempt: StepAttempt = { ...firstAttempt, attempt: 4 };
const local = { allowLocalhost: true };

let server: ReturnType<typeof Bun.serve>;
const at = (path: string) => `http://localhost:${server.port}${path}`;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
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
      if (url.pathname === "/big")
        return new Response("x".repeat(1024 * 1024 + 1));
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
    const result = await runApiRequest(
      config({}),
      emptyInput,
      firstAttempt,
      local,
    );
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

  test("a retried POST carries the same idempotency key", async () => {
    const post = config({ method: "POST", bodyTemplate: { a: 1 } });
    const first = await runApiRequest(post, emptyInput, firstAttempt, local);
    const retry = await runApiRequest(
      post,
      emptyInput,
      { ...firstAttempt, attempt: 2 },
      local,
    );
    expect((first.body as { idempotencyKey: string }).idempotencyKey).toBe(
      "step_123",
    );
    expect((retry.body as { idempotencyKey: string }).idempotencyKey).toBe(
      "step_123",
    );
  });

  test("keeps an idempotency key the config sets", async () => {
    const result = await runApiRequest(
      config({ method: "POST", headers: { "idempotency-key": "mine" } }),
      emptyInput,
      firstAttempt,
      local,
    );
    expect((result.body as { idempotencyKey: string }).idempotencyKey).toBe(
      "mine",
    );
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
    await expect(promise).rejects.toThrow(
      'API request failed with status 404: {"error":"nope"}',
    );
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
    await expect(
      runApiRequest(cfg, emptyInput, firstAttempt, local),
    ).rejects.toBeInstanceOf(RetryableError);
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
    await expect(promise).rejects.toThrow(
      "169.254.169.254, a private or reserved address",
    );
  });

  test("a body over 1 MB fails without retrying", async () => {
    await expect(
      runApiRequest(
        config({ url: at("/big") }),
        emptyInput,
        firstAttempt,
        local,
      ),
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
      runApiRequest(
        config({ url: `http://localhost:${port}/` }),
        emptyInput,
        firstAttempt,
        local,
      ),
    ).rejects.toBeInstanceOf(RetryableError);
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
