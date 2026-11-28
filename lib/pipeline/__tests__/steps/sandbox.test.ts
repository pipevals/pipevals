import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FatalError, RetryableError } from "workflow";
import {
  runSandbox,
  SANDBOX_WRAPPERS,
  type CreateSandbox,
  type SandboxLike,
} from "../../sandbox-runner";
import { SANDBOX_TEMPLATES } from "../../sandbox-limits";
import type { SandboxConfig, StepInput } from "../../types";

const input: StepInput = { steps: { llm: { text: "hi" } }, trigger: { id: 1 } };

interface Fake {
  create: CreateSandbox;
  created: Parameters<CreateSandbox>[0][];
  files: Record<string, string>;
  commands: { cmd: string; args: string[]; env: Record<string, string> }[];
  stopped: number;
}

function fakeSandbox(
  behaviour: {
    exitCode?: number;
    stdout?: string;
    stderr?: string;
    result?: string | null;
    hang?: boolean;
    createError?: Error;
  } = {},
): Fake {
  const fake: Fake = {
    create: null!,
    created: [],
    files: {},
    commands: [],
    stopped: 0,
  };
  const sandbox: SandboxLike = {
    async writeFiles(files) {
      for (const f of files) fake.files[f.path] = f.content.toString("utf8");
    },
    async runCommand({ cmd, args, env, signal }) {
      fake.commands.push({ cmd, args, env });
      if (behaviour.hang) {
        await new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        );
      }
      return {
        exitCode: behaviour.exitCode ?? 0,
        stdout: async () => behaviour.stdout ?? "",
        stderr: async () => behaviour.stderr ?? "",
      };
    },
    async readFileToBuffer() {
      const result =
        behaviour.result === undefined ? '{"score":0.8}' : behaviour.result;
      return result === null ? null : Buffer.from(result);
    },
    async stop() {
      fake.stopped++;
    },
  };
  fake.create = async (params) => {
    fake.created.push(params);
    if (behaviour.createError) throw behaviour.createError;
    return sandbox;
  };
  return fake;
}

function config(overrides: Partial<SandboxConfig> = {}): SandboxConfig {
  return {
    type: "sandbox",
    runtime: "node",
    code: SANDBOX_TEMPLATES.node,
    timeout: 30_000,
    ...overrides,
  };
}

beforeEach(() => {
  process.env.SANDBOX_STEPS = "enabled";
});
afterEach(() => {
  delete process.env.SANDBOX_STEPS;
});

describe("runSandbox", () => {
  test("refuses to run unless the deployment enables sandbox steps", async () => {
    delete process.env.SANDBOX_STEPS;
    const fake = fakeSandbox();
    const promise = runSandbox(config(), input, fake.create);
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow(
      "Sandbox steps are disabled on this deployment",
    );
    expect(fake.created).toHaveLength(0);
  });

  test("runs Node code through the wrapper with the network off", async () => {
    const fake = fakeSandbox();
    const result = await runSandbox(config(), input, fake.create);

    expect(result).toEqual({ score: 0.8 });
    expect(fake.created).toEqual([
      { runtime: "node24", timeout: 90_000, networkPolicy: "deny-all" },
    ]);
    expect(fake.files).toEqual({
      "input.json": JSON.stringify(input),
      "main.mjs": SANDBOX_TEMPLATES.node,
      "run.mjs": SANDBOX_WRAPPERS.node,
    });
    expect(fake.commands).toEqual([
      { cmd: "node", args: ["run.mjs"], env: {} },
    ]);
    expect(fake.stopped).toBe(1);
  });

  test("runs Python code through its wrapper", async () => {
    const fake = fakeSandbox();
    await runSandbox(
      config({ runtime: "python", code: SANDBOX_TEMPLATES.python }),
      input,
      fake.create,
    );
    expect(fake.created[0].runtime).toBe("python3.13");
    expect(Object.keys(fake.files).sort()).toEqual([
      "input.json",
      "main.py",
      "run.py",
    ]);
    expect(fake.commands[0]).toMatchObject({
      cmd: "python3",
      args: ["run.py"],
    });
  });

  test("allows only the listed domains", async () => {
    const fake = fakeSandbox();
    await runSandbox(
      config({ allowDomains: [" api.example.com ", "", "*.npmjs.org"] }),
      input,
      fake.create,
    );
    expect(fake.created[0].networkPolicy).toEqual({
      allow: ["api.example.com", "*.npmjs.org"],
    });
  });

  test.each([
    ["0.5", { value: 0.5 }],
    ['"text"', { value: "text" }],
    ["null", { value: null }],
    ["[1,2]", { value: [1, 2] }],
  ])("wraps a non-object result %s", async (result, expected) => {
    const fake = fakeSandbox({ result });
    expect(await runSandbox(config(), input, fake.create)).toEqual(expected);
  });

  test("a failing command fails once with the end of its output, and stops the sandbox", async () => {
    const fake = fakeSandbox({
      exitCode: 1,
      stderr: `${"x".repeat(5000)}\nTypeError: boom`,
      stdout: "partial log",
    });
    const error = (await runSandbox(config(), input, fake.create).catch(
      (e) => e,
    )) as Error;
    expect(error).toBeInstanceOf(FatalError);
    expect(error.message).toStartWith("Sandbox code exited with code 1:\n…");
    expect(error.message).toContain("TypeError: boom\npartial log");
    expect(error.message.length).toBeLessThan(4200);
    expect(fake.created).toHaveLength(1);
    expect(fake.stopped).toBe(1);
  });

  test("a timeout fails once and stops the sandbox", async () => {
    const fake = fakeSandbox({ hang: true });
    const promise = runSandbox(config({ timeout: 1000 }), input, fake.create);
    await expect(promise).rejects.toBeInstanceOf(FatalError);
    await expect(promise).rejects.toThrow("ran longer than its 1s timeout");
    expect(fake.stopped).toBe(1);
  });

  test("a sandbox that can't start is retried", async () => {
    const fake = fakeSandbox({ createError: new Error("capacity") });
    const promise = runSandbox(config(), input, fake.create);
    await expect(promise).rejects.toBeInstanceOf(RetryableError);
    await expect(promise).rejects.toThrow(
      "Could not start a sandbox: capacity",
    );
  });

  test("a missing or invalid result fails once", async () => {
    await expect(
      runSandbox(config(), input, fakeSandbox({ result: null }).create),
    ).rejects.toThrow("The code finished without a result");
    await expect(
      runSandbox(config(), input, fakeSandbox({ result: "{" }).create),
    ).rejects.toThrow("isn't valid JSON");
  });

  test("a secret reference outside a pipeline run fails", async () => {
    await expect(
      runSandbox(
        config({ env: { KEY: "{{secrets.KEY}}" } }),
        input,
        fakeSandbox().create,
      ),
    ).rejects.toThrow("Secrets can only be resolved in a pipeline run");
  });
});

describe("the wrappers, run locally", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "sandbox-wrapper-"));
    await writeFile(join(dir, "input.json"), JSON.stringify(input));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function run(cmd: string, files: Record<string, string>) {
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dir, name), content);
    }
    const proc = Bun.spawn([cmd, Object.keys(files).at(-1)!], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const exitCode = await proc.exited;
    const result = await readFile(join(dir, "result.json"), "utf8").catch(
      () => null,
    );
    return { exitCode, stderr: await new Response(proc.stderr).text(), result };
  }

  test("Node: logging doesn't affect the result", async () => {
    const out = await run("node", {
      "main.mjs": `export default async function (input) {
  console.log("noise");
  return { score: 0.8, text: input.steps.llm.text };
}`,
      "run.mjs": SANDBOX_WRAPPERS.node,
    });
    expect(out.exitCode).toBe(0);
    expect(JSON.parse(out.result!)).toEqual({ score: 0.8, text: "hi" });
  });

  test("Node: code without a default export is refused", async () => {
    const out = await run("node", {
      "main.mjs": "export function score() { return 1; }",
      "run.mjs": SANDBOX_WRAPPERS.node,
    });
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toContain("Your code must export a default function");
  });

  test("Node: the template runs as is", async () => {
    const out = await run("node", {
      "main.mjs": SANDBOX_TEMPLATES.node,
      "run.mjs": SANDBOX_WRAPPERS.node,
    });
    expect(JSON.parse(out.result!)).toEqual({ score: 1 });
  });

  test("Python: sync and async main both work, and print doesn't matter", async () => {
    const sync = await run("python3", {
      "main.py":
        'def main(input):\n    print("noise")\n    return {"id": input["trigger"]["id"]}\n',
      "run.py": SANDBOX_WRAPPERS.python,
    });
    expect(JSON.parse(sync.result!)).toEqual({ id: 1 });

    const asyncOut = await run("python3", {
      "main.py": "async def main(input):\n    return [1, 2]\n",
      "run.py": SANDBOX_WRAPPERS.python,
    });
    expect(JSON.parse(asyncOut.result!)).toEqual([1, 2]);
  });

  test("Python: code without main is refused", async () => {
    const out = await run("python3", {
      "main.py": "def score(input):\n    return 1\n",
      "run.py": SANDBOX_WRAPPERS.python,
    });
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toContain(
      "Your code must define a function main(input)",
    );
  });

  test("Python: the template runs as is", async () => {
    const out = await run("python3", {
      "main.py": SANDBOX_TEMPLATES.python,
      "run.py": SANDBOX_WRAPPERS.python,
    });
    expect(JSON.parse(out.result!)).toEqual({ score: 1 });
  });
});
