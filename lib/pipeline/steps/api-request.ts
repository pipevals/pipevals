import type { ApiRequestConfig, StepHandler } from "../types";
import { currentAttempt, runApiRequest } from "../api-request-runner";

// The implementation lives in api-request-runner.ts. Only this step body uses
// it, so the workflow bundle leaves out its Node.js and database imports.
export const apiRequestHandler: StepHandler<ApiRequestConfig> = async (
  config,
  input,
) => {
  "use step";
  return runApiRequest(config, input, currentAttempt());
};
