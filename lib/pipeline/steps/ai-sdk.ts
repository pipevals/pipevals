import { FatalError } from "workflow";
import { generateText, gateway, jsonSchema, Output } from "ai";
import type { AiSdkConfig, StepHandler } from "../types";
import { fillTemplate } from "../fill-template";

/** Enough for a model that thinks for long. The SDK's own retries count in. */
const MODEL_TIMEOUT_MS = 5 * 60_000;

export const aiSdkHandler: StepHandler<AiSdkConfig> = async (config, input) => {
  "use step";
  const context = { steps: input.steps, trigger: input.trigger };
  const prompt = String(fillTemplate("The prompt", config.promptTemplate, context));
  const model = gateway(config.model);

  const start = Date.now();
  const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);

  try {
    if (config.responseFormat) {
      const resolvedSchema = fillTemplate(
        "The response format",
        config.responseFormat,
        context,
      ) as Record<string, unknown>;
      const result = await generateText({
        model,
        prompt,
        output: Output.object({ schema: jsonSchema(resolvedSchema) }),
        temperature: config.temperature,
        maxOutputTokens: config.maxTokens,
        abortSignal: signal,
      });
      const latencyMs = Math.round(Date.now() - start);

      return {
        object: result.output,
        usage: result.usage,
        latencyMs,
      };
    }

    const result = await generateText({
      model,
      prompt,
      temperature: config.temperature,
      maxOutputTokens: config.maxTokens,
      abortSignal: signal,
    });
    const latencyMs = Math.round(Date.now() - start);

    return {
      text: result.text,
      usage: result.usage,
      latencyMs,
    };
  } catch (error) {
    // Another try would take as long again, and the model is paid for each one.
    if (signal.aborted) throw new FatalError("The model didn't answer within 5 minutes");
    throw error;
  }
};
