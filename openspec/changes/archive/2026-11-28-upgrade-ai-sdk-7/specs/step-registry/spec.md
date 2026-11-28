## MODIFIED Requirements

### Requirement: AI SDK step

The system SHALL provide an `ai_sdk` step type that invokes an LLM via the AI SDK's Vercel AI Gateway. Config MUST include model (a gateway string in `provider/model` format, e.g. `"openai/gpt-4o"`), prompt template (with dot-path expressions), and optional parameters (temperature, maxTokens, responseFormat). The handler MUST call `generateText` and return the generated text or object, the AI SDK's token usage (`inputTokens`, `outputTokens`, `totalTokens` and their details), and the latency. When `responseFormat` is set, the handler MUST request structured output with `output: Output.object({ schema: jsonSchema(responseFormat) })` and return it under `object`.

#### Scenario: Generate text

- **WHEN** an ai_sdk step is configured with model "openai/gpt-4o" and a prompt template referencing upstream output
- **THEN** the handler resolves the template, calls generateText via the gateway, and returns `{ "text": "...", "usage": { "inputTokens": N, "outputTokens": N, "totalTokens": N, ... }, "latencyMs": N }`

#### Scenario: Generate structured object

- **WHEN** an ai_sdk step config includes a responseFormat (JSON schema)
- **THEN** the handler calls generateText with an `Output.object` built from that schema and returns `{ "object": { ... }, "usage": { ... }, "latencyMs": N }`, where `object` is the validated structured output
