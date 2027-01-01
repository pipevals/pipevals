import { describe, expect, test, mock, beforeEach, spyOn } from "bun:test";
import { FatalError } from "workflow";
import type { AiSdkConfig, StepInput } from "../../types";
import { endOf } from "../end-of";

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

  test.each([
    ["prompt", { promptTemplate: "${trigger.long}".repeat(3) }],
    [
      "response format",
      {
        promptTemplate: "Score this",
        responseFormat: { a: "trigger.long", b: "trigger.long", c: "trigger.long" },
      },
    ],
  ])("a %s of more than 2 MB never reaches the model", async (_, config) => {
    const call = aiSdkHandler(
      { type: "ai_sdk", model: "anthropic/claude-sonnet-4.5", ...config },
      { steps: {}, trigger: { long: "x".repeat(1024 * 1024) } },
    );

    const error = await endOf(call);

    expect(error).toBeInstanceOf(FatalError);
    expect((error as Error).message).toContain("is larger than 2 MB");
    expect(mockGenerateText).not.toHaveBeenCalled();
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

    const calls = mockGenerateText.mock.calls as unknown as [Record<string, unknown>][];
    expect(calls[0][0].prompt).toBe("resolved prompt");
  });

  describe("a model that doesn't answer", () => {
    const config: AiSdkConfig = {
      type: "ai_sdk",
      model: "anthropic/claude-sonnet-4.5",
      promptTemplate: "Hello world",
    };
    const silent = (options: Record<string, unknown>) =>
      new Promise<never>((_, reject) => {
        const signal = options.abortSignal as AbortSignal | undefined;
        signal?.addEventListener("abort", () => reject(signal.reason));
      });

    test.each([
      ["a text", config],
      ["an object", { ...config, responseFormat: { type: "object" } }],
    ])(
      "ends the step after five minutes, for good: %s",
      async (_, asked) => {
        const limits: number[] = [];
        const timeout = AbortSignal.timeout.bind(AbortSignal);
        using _clock = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
          limits.push(ms);
          return timeout(5);
        });
        mockGenerateText.mockImplementationOnce(silent);

        const error = await aiSdkHandler(asked, emptyInput).catch((error: unknown) => error);

        expect(limits).toEqual([300_000]);
        // Workflow tries a step again after any other error, and each try is paid for.
        expect(error).toBeInstanceOf(FatalError);
        expect((error as Error).message).toBe("The model didn't answer within 5 minutes");
      },
      2_000,
    );

    test("leaves any other failure to be tried again", async () => {
      mockGenerateText.mockImplementationOnce(() => Promise.reject(new Error("overloaded")));
      const error = await aiSdkHandler(config, emptyInput).catch((error: unknown) => error);
      expect(error).not.toBeInstanceOf(FatalError);
      expect((error as Error).message).toBe("overloaded");
    });
  });
});
