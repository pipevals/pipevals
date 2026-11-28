import { describe, expect, test, mock, beforeEach } from "bun:test";
import type { AiSdkConfig, StepInput } from "../../types";

const textUsage = { inputTokens: 10, outputTokens: 20, totalTokens: 30 };
const objectUsage = { inputTokens: 15, outputTokens: 25, totalTokens: 40 };

const mockGenerateText = mock((options: Record<string, unknown>) =>
  Promise.resolve(
    options.output
      ? { output: { score: 0.85, reasoning: "good" }, usage: objectUsage }
      : { text: "mocked response", usage: textUsage },
  ),
);

const mockGateway = mock(() => "mock-model");

mock.module("ai", () => ({
  generateText: mockGenerateText,
  gateway: mockGateway,
  jsonSchema: (schema: unknown) => ({ jsonSchema: schema }),
  Output: {
    object: (spec: { schema: unknown }) => ({ type: "object", ...spec }),
  },
}));

const { aiSdkHandler } = await import("../../steps/ai-sdk");

const emptyInput: StepInput = { steps: {}, trigger: {} };

describe("aiSdkHandler", () => {
  beforeEach(() => {
    mockGenerateText.mockClear();
  });

  test("generateText returns text, usage, and latencyMs", async () => {
    const config: AiSdkConfig = {
      type: "ai_sdk",
      model: "anthropic/claude-sonnet-4.5",
      promptTemplate: "Hello world",
      temperature: 0.7,
    };

    const result = await aiSdkHandler(config, emptyInput);

    expect(result.text).toBe("mocked response");
    expect(result.usage).toEqual(textUsage);
    expect(typeof result.latencyMs).toBe("number");
    expect(mockGenerateText).toHaveBeenCalledTimes(1);
  });

  test("structured output uses generateText with Output.object when responseFormat is set", async () => {
    const responseFormat = {
      type: "object",
      properties: { score: { type: "number" } },
    };
    const config: AiSdkConfig = {
      type: "ai_sdk",
      model: "anthropic/claude-sonnet-4.5",
      promptTemplate: "Score this response",
      responseFormat,
      maxTokens: 200,
    };

    const result = await aiSdkHandler(config, emptyInput);

    expect(result.object).toEqual({ score: 0.85, reasoning: "good" });
    expect(result.usage).toEqual(objectUsage);
    expect(typeof result.latencyMs).toBe("number");
    expect(mockGenerateText).toHaveBeenCalledTimes(1);
    const [options] = mockGenerateText.mock.calls[0];
    expect(options.output).toEqual({
      type: "object",
      schema: { jsonSchema: responseFormat },
    });
    expect(options.maxOutputTokens).toBe(200);
    expect(options.prompt).toBe("Score this response");
  });

  test("resolves dot-path in prompt template", async () => {
    const config: AiSdkConfig = {
      type: "ai_sdk",
      model: "anthropic/claude-sonnet-4.5",
      promptTemplate: "steps.prev.text",
    };
    const input: StepInput = {
      steps: { prev: { text: "resolved prompt" } },
      trigger: {},
    };

    await aiSdkHandler(config, input);

    const calls = mockGenerateText.mock.calls as unknown as [
      Record<string, unknown>,
    ][];
    expect(calls[0][0].prompt).toBe("resolved prompt");
  });
});
