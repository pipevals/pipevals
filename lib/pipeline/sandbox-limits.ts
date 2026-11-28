/** Sandbox step limits and code templates, shared by the step and the editor. */
export const DEFAULT_SANDBOX_TIMEOUT_MS = 30_000;
export const MAX_SANDBOX_TIMEOUT_MS = 300_000;
export const MIN_SANDBOX_TIMEOUT_MS = 1_000;

export const SANDBOX_TEMPLATES = {
  node: `// input is { steps, trigger }. Return a JSON value; console output is ignored.
export default async function (input) {
  return { score: 1 };
}
`,
  python: `# input is {"steps": ..., "trigger": ...}. Return a JSON value; print output is ignored.
def main(input):
    return {"score": 1}
`,
} as const;

/** Sandbox steps start billable sandboxes, so a deployment turns them on explicitly. */
export function sandboxStepsEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.SANDBOX_STEPS === "enabled";
}
