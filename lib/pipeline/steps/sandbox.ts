import type { SandboxConfig, StepHandler } from "../types";
import { runSandbox } from "../sandbox-runner";

// The implementation lives in sandbox-runner.ts. Only this step body uses it,
// so the workflow bundle leaves out the sandbox SDK and database imports.
export const sandboxHandler: StepHandler<SandboxConfig> = async (
  config,
  input,
) => {
  "use step";
  return runSandbox(config, input);
};
