import { FatalError } from "workflow";
import type { ConditionConfig, StepHandler } from "../types";
import {
  evaluate,
  ExpressionTypeError,
  formatExpressionError,
  parse,
} from "../expression";

export const conditionHandler: StepHandler<ConditionConfig> = async (
  config,
  input,
) => {
  "use step";
  const parsed = parse(config.expression);
  if (!parsed.ok) {
    throw new FatalError(
      `Invalid condition expression "${config.expression}": ${formatExpressionError(config.expression, parsed.error)}`,
    );
  }

  let result: boolean;
  try {
    result = evaluate(parsed.expression, {
      steps: input.steps,
      trigger: input.trigger,
    });
  } catch (error) {
    // A retry can't change the operand types, so don't retry.
    if (error instanceof ExpressionTypeError) {
      throw new FatalError(error.message);
    }
    throw error;
  }

  return { branch: result ? config.handles[0] : config.handles[1] };
};
