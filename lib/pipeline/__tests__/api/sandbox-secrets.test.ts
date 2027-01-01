import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { FatalError } from "workflow";
import { setupMocks, createAuthenticatedUser, type TestContext } from "./setup";

process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
await setupMocks();

const { runSandbox } = await import("@/lib/pipeline/sandbox-runner");
const { createSecret } = await import("@/lib/secrets/store");
type SandboxConfig = import("@/lib/pipeline/types").SandboxConfig;
type CreateSandbox = import("@/lib/pipeline/sandbox-runner").CreateSandbox;

const VALUE = "scorer-key-0123456789";
const SERVICE_KEY = '{"user":"scorer","password":"placeholder-pass-1"}';
let owner: TestContext;
let seenEnv: Record<string, string> = {};

function fake(behaviour: { exitCode: number; stdout: string; result?: string }): CreateSandbox {
  return async () => ({
    writeFiles: async () => {},
    runCommand: async ({ env }) => {
      seenEnv = env;
      return { exitCode: behaviour.exitCode };
    },
    readFile: async ({ path }) =>
      (async function* () {
        if (path === "result.json") yield Buffer.from(behaviour.result ?? "{}");
        if (path === "stdout.txt") yield Buffer.from(behaviour.stdout);
      })(),
    stop: async () => {},
  });
}

beforeAll(async () => {
  process.env.SANDBOX_STEPS = "enabled";
  owner = await createAuthenticatedUser();
  await createSecret(owner.organizationId, "SCORER_KEY", VALUE, owner.userId);
  await createSecret(owner.organizationId, "PIN", "987654321", owner.userId);
  await createSecret(owner.organizationId, "SERVICE_KEY", SERVICE_KEY, owner.userId);
});
afterAll(() => {
  delete process.env.SANDBOX_STEPS;
});

function config(): SandboxConfig {
  return {
    type: "sandbox",
    runtime: "node",
    code: "export default () => ({})",
    timeout: 30_000,
    env: { API_KEY: "{{secrets.SCORER_KEY}}", MODE: "test" },
    organizationId: owner.organizationId,
  };
}

describe("sandbox secrets", () => {
  test("passes the secret in the environment and redacts it from the result", async () => {
    const result = await runSandbox(
      config(),
      { steps: {}, trigger: {} },
      fake({
        exitCode: 0,
        stdout: "",
        result: JSON.stringify({ echoed: VALUE }),
      }),
    );
    expect(seenEnv).toEqual({ API_KEY: VALUE, MODE: "test" });
    expect(result).toEqual({ echoed: "[secret SCORER_KEY]" });
  });

  test.each([
    ['{"pin":987654321,"score":0.9876}', { pin: "[secret PIN]", score: 0.9876 }],
    ["987654321", { value: "[secret PIN]" }],
  ])("redacts a secret the code returns as a number in %s", async (returned, expected) => {
    const result = await runSandbox(
      { ...config(), env: { PIN: "{{secrets.PIN}}" } },
      { steps: {}, trigger: {} },
      fake({ exitCode: 0, stdout: "", result: returned }),
    );
    expect(seenEnv).toEqual({ PIN: "987654321" });
    expect(result).toEqual(expected);
  });

  test.each([
    ["PADDED", "0042", "42", "[secret PADDED]"],
    ["ZEROS", "0000", "0", "[secret ZEROS]"],
    ["SIGNED", "+042", "42", "[secret SIGNED]"],
    ["WITH_NEWLINE", "0042\n", "42", "[secret WITH_NEWLINE]"],
    ["SPACES", "    ", "0", 0],
    ["HEX", "0x01", "1", 1],
    ["SHORT", "042", "42", 42],
  ])("the secret %s = %p returned as %s is saved as %p", async (name, secret, returned, saved) => {
    await createSecret(owner.organizationId, name, secret, owner.userId);
    const result = await runSandbox(
      { ...config(), env: { PIN: `{{secrets.${name}}}` } },
      { steps: {}, trigger: {} },
      fake({ exitCode: 0, stdout: "", result: `{"pin":${returned}}` }),
    );
    expect(seenEnv).toEqual({ PIN: secret });
    expect(result).toEqual({ pin: saved });
  });

  test.each([
    ["HEXADECIMAL", "0xdeadbeef", "3735928559", "[secret HEXADECIMAL]"],
    [
      "HEXADECIMAL_64_BIT",
      "0xab54a98ceb1f0ad2",
      "12345678901234567890",
      "[secret HEXADECIMAL_64_BIT]",
    ],
    ["OCTAL", "0o17777", "8191", "[secret OCTAL]"],
    ["BINARY", "0b1111101000", "1000", "[secret BINARY]"],
    ["HEXADECIMAL_ONE", "0x01", "1", 1],
    ["BINARY_ONE", " 0b1", "1", 1],
    ["BLANK", "    ", "0", 0],
  ])(
    "the secret %s = %p returned as %s, also in text and as a key, is saved as %p",
    async (name, secret, pin, saved) => {
      await createSecret(owner.organizationId, name, secret, owner.userId);
      const result = await runSandbox(
        { ...config(), env: { PIN: `{{secrets.${name}}}` } },
        { steps: {}, trigger: {} },
        fake({
          exitCode: 0,
          stdout: "",
          result: `{"pin":${pin},"note":"used pin ${pin}","${pin}":true}`,
        }),
      );
      expect(seenEnv).toEqual({ PIN: secret });
      expect(result).toEqual({ pin: saved, note: `used pin ${saved}`, [saved]: true });
    },
  );

  test.each([
    ["alone", SERVICE_KEY, { value: "[secret SERVICE_KEY]" }],
    [
      "nested, its keys in another order",
      '{"used":{"password":"placeholder-pass-1","user":"scorer"},"score":1}',
      { used: "[secret SERVICE_KEY]", score: 1 },
    ],
    [
      "with more entries",
      '{"user":"scorer","password":"placeholder-pass-1","score":1}',
      { user: "[secret SERVICE_KEY]", password: "[secret SERVICE_KEY]", score: 1 },
    ],
    ["in part", '{"user":"scorer","score":1}', { user: "scorer", score: 1 }],
  ])("a JSON secret the code returns parsed is redacted: %s", async (_where, returned, saved) => {
    const result = await runSandbox(
      { ...config(), env: { KEY: "{{secrets.SERVICE_KEY}}" } },
      { steps: {}, trigger: {} },
      fake({ exitCode: 0, stdout: "", result: returned }),
    );
    expect(seenEnv).toEqual({ KEY: SERVICE_KEY });
    expect(result).toEqual(saved);
  });

  test("redacts a printed secret from the failure message", async () => {
    const error = (await runSandbox(
      config(),
      { steps: {}, trigger: {} },
      fake({ exitCode: 1, stdout: `key is ${VALUE}` }),
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toContain("key is [secret SCORER_KEY]");
    expect(error.message).not.toContain(VALUE);
  });

  test("redacts a printed secret that ends in a newline", async () => {
    await createSecret(owner.organizationId, "ENDS_IN_NEWLINE", "placeholder-9\n", owner.userId);
    const error = (await runSandbox(
      { ...config(), env: { API_KEY: "{{secrets.ENDS_IN_NEWLINE}}" } },
      { steps: {}, trigger: {} },
      fake({ exitCode: 1, stdout: "key is placeholder-9\n" }),
    ).catch((e) => e)) as Error;
    expect(error.message).toBe("Sandbox code exited with code 1:\nkey is [secret ENDS_IN_NEWLINE]");
  });

  test("the kept tail of a failure holds no part of a printed secret", async () => {
    // The message keeps the last 4096 characters, which start 13 characters
    // into the secret.
    const error = (await runSandbox(
      config(),
      { steps: {}, trigger: {} },
      fake({ exitCode: 1, stdout: `${VALUE}${"x".repeat(4096 - 8)}` }),
    ).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).not.toContain(VALUE.slice(-8));
  });

  test("an unknown secret fails once", async () => {
    const promise = runSandbox(
      { ...config(), env: { K: "{{secrets.MISSING}}" } },
      { steps: {}, trigger: {} },
      fake({ exitCode: 0, stdout: "" }),
    );
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow("Secret MISSING is not defined in this organization");
  });
});
