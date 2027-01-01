import { FatalError } from "workflow";
import { resolveDotPath, resolveTemplate } from "@pipevals/workflow-walker";
import { jsonSize, MAX_STEP_SIZE } from "./step-size";

/**
 * Fills a template from run data, which may bring in up to `MAX_STEP_SIZE`. A
 * short template can ask for the same long value many times, so each value is
 * counted before the text is put together. `what` is filled, for the error.
 */
export function fillTemplate(
  what: string,
  template: unknown,
  context: Record<string, unknown>,
): unknown {
  let left = MAX_STEP_SIZE;
  // The walker looks a reference up as one key where there is such a key, and
  // here there is any.
  const counted = new Proxy<Record<string, unknown>>(
    {},
    {
      has: () => true,
      get: (_, reference) => {
        const value = resolveDotPath(context, String(reference));
        left -= jsonSize(value, left);
        if (left < 0) {
          throw new FatalError(`${what} is larger than 2 MB with the run's data filled in`);
        }
        return value;
      },
    },
  );
  return resolveTemplate(template, counted);
}
