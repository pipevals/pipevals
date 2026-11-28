# Tasks

## 1. Upgrade

- [ ] 1.1 Upgrade `ai` to ^7; verified by `bun check`, `bun run test` and `next build` passing with no code changes
- [ ] 1.2 Generate structured output with `generateText` and `Output.object` instead of `generateObject`; verified by `lib/pipeline/__tests__/steps/ai-sdk.test.ts` asserting the `generateText` call and the `object` result
- [ ] 1.3 Add `Output` to the shared `ai` module mock in `lib/pipeline/__tests__/api/setup.ts`; verified by `bun run test`

## 2. Verification

- [ ] 2.1 Run one text and one structured `ai_sdk` call against the real AI Gateway; both return the expected shape
- [ ] 2.2 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate upgrade-ai-sdk-7 --strict` passes

## Workflow follow-up

- Archive with `openspec archive upgrade-ai-sdk-7` once the tasks are done.
