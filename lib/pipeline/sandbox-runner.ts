import { FatalError, RetryableError } from "workflow";
import type { SandboxConfig, StepInput } from "./types";
import {
  DEFAULT_SANDBOX_TIMEOUT_MS,
  MAX_SANDBOX_TIMEOUT_MS,
  MIN_SANDBOX_TIMEOUT_MS,
  sandboxStepsEnabled,
} from "./sandbox-limits";
import { MAX_STEP_SIZE } from "./step-size";
import { isTooDeep, MAX_JSON_DEPTH } from "@/lib/json-depth";
import {
  findSecretReferences,
  redactError,
  redactSecrets,
  substituteSecrets,
  type ResolvedSecrets,
} from "@/lib/secrets/references";
import { SecretsNotConfiguredError } from "@/lib/secrets/crypto";
import { resolveSecrets, SecretNotFoundError } from "@/lib/secrets/store";

export class SandboxTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Sandbox code ran longer than its ${timeoutMs / 1000}s timeout`);
    this.name = "SandboxTimeoutError";
  }
}

/** The part of a Vercel Sandbox the step uses, so tests can pass a fake. */
export interface SandboxLike {
  writeFiles(files: { path: string; content: Buffer }[]): Promise<void>;
  runCommand(params: {
    cmd: string;
    args: string[];
    env: Record<string, string>;
    signal: AbortSignal;
  }): Promise<{ exitCode: number }>;
  readFile(file: { path: string }): Promise<AsyncIterable<string | Uint8Array> | null>;
  stop(): Promise<unknown>;
}

export type CreateSandbox = (params: {
  runtime: "node24" | "python3.13";
  timeout: number;
  networkPolicy: "deny-all" | { allow: string[] };
}) => Promise<SandboxLike>;

async function createVercelSandbox(params: Parameters<CreateSandbox>[0]): Promise<SandboxLike> {
  const { Sandbox } = await import("@vercel/sandbox");
  return Sandbox.create(params);
}

const SETUP_ALLOWANCE_MS = 60_000;
const OUTPUT_TAIL_BYTES = 4096;

// Fixed wrappers: the user's code is its own module, unchanged, and the result
// travels through a file, so whatever the code prints doesn't matter.
const NODE_WRAPPER = `import { readFile, writeFile } from "node:fs/promises";
import * as code from "./main.mjs";
const main = code.default;
if (typeof main !== "function") {
  console.error("Your code must export a default function, like: export default async function (input) { ... }");
  process.exit(1);
}
const input = JSON.parse(await readFile("input.json", "utf8"));
await writeFile("result.json", JSON.stringify((await main(input)) ?? null));
`;

const PYTHON_WRAPPER = `import asyncio, inspect, json, sys
try:
    from main import main
except ImportError:
    sys.exit("Your code must define a function main(input)")
with open("input.json") as f:
    data = json.load(f)
result = main(data)
if inspect.isawaitable(result):
    result = asyncio.run(result)
with open("result.json", "w") as f:
    json.dump(result, f)
`;

/**
 * Starts a command with its output in files. While a command runs, the SDK
 * keeps all that it prints in memory here, however much that is.
 */
const PRINT_INTO_FILES = ["-c", 'exec "$@" >stdout.txt 2>stderr.txt', "sh"];

/** The fixed parts, for tests that run them with a local sh, node or python3. */
export const SANDBOX_WRAPPERS = { node: NODE_WRAPPER, python: PYTHON_WRAPPER };
export const sandboxCommand = (cmd: string, wrapperPath: string) => ({
  cmd: "sh",
  args: [...PRINT_INTO_FILES, cmd, wrapperPath],
});

const RUNTIMES = {
  node: {
    runtime: "node24",
    cmd: "node",
    main: "main.mjs",
    wrapper: ["run.mjs", NODE_WRAPPER],
  },
  python: {
    runtime: "python3.13",
    cmd: "python3",
    main: "main.py",
    wrapper: ["run.py", PYTHON_WRAPPER],
  },
} as const;

function tail(text: string): string {
  return text.length > OUTPUT_TAIL_BYTES ? `…${text.slice(-OUTPUT_TAIL_BYTES)}` : text;
}

/**
 * The text of a file that the code has written. Null without such a file.
 * Undefined if it is larger than a step's output may be: it isn't read further.
 */
async function readText(sandbox: SandboxLike, path: string): Promise<string | null | undefined> {
  const file = await sandbox.readFile({ path });
  if (!file) return null;
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of file) {
    text += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    if (text.length > MAX_STEP_SIZE) return undefined;
  }
  return text + decoder.decode();
}

async function loadSecrets(config: SandboxConfig): Promise<ResolvedSecrets> {
  const names = findSecretReferences(config.env ?? {});
  if (names.length === 0) return new Map();
  if (!config.organizationId) {
    throw new FatalError("Secrets can only be resolved in a pipeline run");
  }
  try {
    return await resolveSecrets(config.organizationId, names);
  } catch (error) {
    if (error instanceof SecretNotFoundError || error instanceof SecretsNotConfiguredError) {
      throw new FatalError(error.message);
    }
    throw error;
  }
}

/**
 * The sandbox step: runs the user's code in a fresh Vercel Sandbox with the
 * step input, and returns what the code returned.
 */
export async function runSandbox(
  config: SandboxConfig,
  input: StepInput,
  createSandbox: CreateSandbox = createVercelSandbox,
): Promise<Record<string, unknown>> {
  if (!sandboxStepsEnabled()) {
    throw new FatalError(
      "Sandbox steps are disabled on this deployment. Set SANDBOX_STEPS=enabled to turn them on.",
    );
  }
  const runtime = RUNTIMES[config.runtime];
  if (!runtime) throw new FatalError(`Unknown sandbox runtime "${config.runtime}"`);
  const timeoutMs = Math.min(
    Math.max(config.timeout ?? DEFAULT_SANDBOX_TIMEOUT_MS, MIN_SANDBOX_TIMEOUT_MS),
    MAX_SANDBOX_TIMEOUT_MS,
  );

  const secrets = await loadSecrets(config);
  try {
    const env = substituteSecrets(config.env ?? {}, secrets);
    const allow = (config.allowDomains ?? []).map((d) => d.trim()).filter(Boolean);

    let sandbox: SandboxLike;
    try {
      sandbox = await createSandbox({
        runtime: runtime.runtime,
        timeout: timeoutMs + SETUP_ALLOWANCE_MS,
        networkPolicy: allow.length > 0 ? { allow } : "deny-all",
      });
    } catch (error) {
      // Capacity and quota errors are worth another try.
      throw new RetryableError(
        `Could not start a sandbox: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    try {
      const [wrapperPath, wrapper] = runtime.wrapper;
      await sandbox.writeFiles([
        {
          path: "input.json",
          content: Buffer.from(JSON.stringify({ steps: input.steps, trigger: input.trigger })),
        },
        { path: runtime.main, content: Buffer.from(config.code) },
        { path: wrapperPath, content: Buffer.from(wrapper) },
      ]);

      const signal = AbortSignal.timeout(timeoutMs);
      let command;
      try {
        command = await sandbox.runCommand({
          ...sandboxCommand(runtime.cmd, wrapperPath),
          env,
          signal,
        });
      } catch (error) {
        if (signal.aborted) {
          throw new FatalError(new SandboxTimeoutError(timeoutMs).message);
        }
        throw new RetryableError(
          `The sandbox stopped responding: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      if (command.exitCode !== 0) {
        const exited = `Sandbox code exited with code ${command.exitCode}`;
        const stderr = await readText(sandbox, "stderr.txt");
        const stdout = await readText(sandbox, "stdout.txt");
        // Redact before keeping the tail: a secret cut in half no longer matches.
        // So a text that wasn't read to its end isn't shown at all.
        if (stderr === undefined || stdout === undefined) {
          throw new FatalError(`${exited}. It printed more than 2 MB, too much to show here`);
        }
        const printed = [stderr?.trim(), stdout?.trim()].filter(Boolean).join("\n");
        const output = redactSecrets(printed, secrets);
        throw new FatalError(output ? `${exited}:\n${tail(output)}` : exited);
      }

      const text = await readText(sandbox, "result.json");
      if (text === null) throw new FatalError("The code finished without a result");
      if (text === undefined) throw new FatalError("The code's result is larger than 2 MB");
      let result: unknown;
      try {
        result = JSON.parse(text);
      } catch {
        throw new FatalError("The code's result isn't valid JSON");
      }
      // Before the redaction, which calls itself for each level.
      if (isTooDeep(result)) {
        throw new FatalError(`The code's result is nested more than ${MAX_JSON_DEPTH} levels deep`);
      }
      // Redact before wrapping: an object that is a whole secret becomes text.
      const output = redactSecrets(result, secrets);
      return output !== null && typeof output === "object" && !Array.isArray(output)
        ? (output as Record<string, unknown>)
        : { value: output };
    } finally {
      await sandbox.stop().catch(() => {});
    }
  } catch (error) {
    throw redactError(error, secrets);
  }
}
