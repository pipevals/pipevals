# Proposal

## Why

Pipevals is on AI SDK 6, and the `ai_sdk` step still calls `generateObject`, which AI SDK 6 deprecated in favour of `generateText` with an `output` setting. AI SDK 7 is the current major. The `step-registry` spec also still describes the AI SDK 4 usage shape (`promptTokens`, `completionTokens`) and `generateObject`.

## What Changes

- Upgrade `ai` from 6 to 7. AI SDK 7 requires Node.js 22 or later and ESM. Pipevals already needs Node.js 22.19 for `@vercel/sandbox` 4, and Next.js loads the SDK as ESM.
- The `ai_sdk` step generates structured output with `generateText` and `output: Output.object({ schema: jsonSchema(responseFormat) })` instead of `generateObject`. The step's result keeps the `object` key, so existing dot-paths such as `steps.judge.object.score` keep working.
- The step returns AI SDK's `LanguageModelUsage` as `usage`: `inputTokens`, `outputTokens`, `totalTokens` and the token detail objects.
- No other AI SDK 7 breaking change applies: pipevals does not use `system`, `experimental_output`, `prepareStep`, telemetry options, tools or UI hooks.

## Capabilities

### New Capabilities

### Modified Capabilities
- `step-registry`: the AI SDK step's structured-output call and usage shape.

## Impact

- `package.json`, `bun.lock`, `lib/pipeline/steps/ai-sdk.ts` and the `ai` module mocks in its tests and in the shared API test setup.
- Step outputs recorded before the upgrade keep their stored usage objects; only new runs use the AI SDK 7 shape.
