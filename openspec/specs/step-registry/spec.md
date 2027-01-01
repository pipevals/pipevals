# step-registry Specification

## Purpose
Define the step handler contract and the built-in step types (API request, AI SDK, sandbox, condition, transform, metric capture, human review) that the walker executes.

## Requirements

### Requirement: Step handler interface

Every step handler SHALL have the signature `(config, input: StepInput) => Promise<StepOutput>`, compatible with the `StepHandler` type of the `@pipevals/workflow-walker` package. Pipevals handlers MAY declare a typed config (for example `AiSdkConfig`) and are registered in the walker registry as package `StepHandler`s. `StepInput` is `{ steps, trigger }`: `steps` holds each direct predecessor's output keyed by node id and, when the predecessor has a slug, also by slug.

#### Scenario: Handler receives resolved inputs

- **WHEN** a handler is invoked for a node whose direct predecessors are A (slug `gen`) and B (no slug)
- **THEN** the input object contains `{ steps: { [nodeAId]: outputA, gen: outputA, [nodeBId]: outputB }, trigger: <trigger payload> }`

#### Scenario: Handler returns JSON-serializable output

- **WHEN** a handler completes execution
- **THEN** it returns a plain JSON object compatible with the package's `StepOutput` type

### Requirement: Size of what a step gives back and sends

The system SHALL fail a step once, without another try, when its output has more than 2 MB of JSON (2,097,152 characters, escapes aside) or more than 100 objects and arrays inside each other. It MUST check this before the output is saved and handed on, because each step that follows saves it again with its input. An API's answer and the result of a sandbox's code MUST be checked for their levels before secrets are replaced in them.

The values that a prompt, a response format, and the headers and body of an API request take in from run data MUST NOT have more than 2 MB either, a value that is used twice counting twice. A step above that MUST fail before the text is put together, and nothing is sent.

#### Scenario: Steps that double their value

- **WHEN** each `transform` step in a row writes the output of the one before it into two fields
- **THEN** the first step whose output has more than 2 MB fails with a message that says so, and so does the run

#### Scenario: Short prompt with a long value

- **WHEN** an `ai_sdk` step's prompt uses an answer of 1 MB three times
- **THEN** the step fails with the error `The prompt is larger than 2 MB with the run's data filled in`, and the model isn't asked

#### Scenario: Answer nested too deep

- **WHEN** an API answers with 101 arrays inside each other
- **THEN** the step fails once with a message that says so

### Requirement: API request step

The system SHALL provide an `api_request` step type that makes an HTTP request. Config MUST include url, method, headers (optional), body template (optional), `timeoutMs` (optional, default 30000, at most 120000) and `failOnErrorStatus` (optional, default true). The body template MUST support dot-path expressions referencing upstream outputs. The handler MUST return the response body, parsed as JSON when possible, along with the HTTP status code.

#### Scenario: Successful API call

- **WHEN** an api_request step is configured with `POST https://api.example.com/check` and body `{ "text": "steps.nodeA.response" }`
- **THEN** the handler resolves the dot-path, sends the request, and returns `{ "status": 200, "body": { ... } }`

#### Scenario: API call failure

- **WHEN** an api_request step with `failOnErrorStatus` on receives a 404 response
- **THEN** the handler fails once, without retrying, with an error that includes the status code and response body

#### Scenario: Error status as output

- **WHEN** an api_request step with `failOnErrorStatus` off receives a 404 response
- **THEN** the handler returns `{ "status": 404, "body": { ... } }`

### Requirement: AI SDK step

The system SHALL provide an `ai_sdk` step type that invokes an LLM via the AI SDK's Vercel AI Gateway. Config MUST include model (a gateway string in `provider/model` format, e.g. `"openai/gpt-4o"`), prompt template (with dot-path expressions), and optional parameters (temperature, maxTokens, responseFormat). The handler MUST call `generateText` and return the generated text or object, the AI SDK's token usage (`inputTokens`, `outputTokens`, `totalTokens` and their details), and the latency. When `responseFormat` is set, the handler MUST request structured output with `output: Output.object({ schema: jsonSchema(responseFormat) })` and return it under `object`. A model that hasn't answered after 5 minutes, the AI SDK's own retries included, MUST fail the step, and the step MUST NOT be retried, because each try is paid for.

#### Scenario: Generate text

- **WHEN** an ai_sdk step is configured with model "openai/gpt-4o" and a prompt template referencing upstream output
- **THEN** the handler resolves the template, calls generateText via the gateway, and returns `{ "text": "...", "usage": { "inputTokens": N, "outputTokens": N, "totalTokens": N, ... }, "latencyMs": N }`

#### Scenario: Generate structured object

- **WHEN** an ai_sdk step config includes a responseFormat (JSON schema)
- **THEN** the handler calls generateText with an `Output.object` built from that schema and returns `{ "object": { ... }, "usage": { ... }, "latencyMs": N }`, where `object` is the validated structured output

#### Scenario: Model stays silent

- **WHEN** the model hasn't answered after 5 minutes
- **THEN** the step fails with a message that says so, and isn't retried

### Requirement: Sandbox step

The system SHALL provide a `sandbox` step type that executes user-defined code in an isolated sandbox environment. Config MUST include runtime (e.g., "node", "python"), code (string), and timeout (milliseconds). The handler MUST pass the resolved input as a global variable to the sandbox and return the sandbox's output.

#### Scenario: Execute scoring code

- **WHEN** a sandbox step is configured with Node.js runtime and code that computes a similarity score from the input
- **THEN** the handler runs the code in the sandbox with input available, and returns the code's output

#### Scenario: Sandbox timeout

- **WHEN** sandbox execution exceeds the configured timeout
- **THEN** the handler kills the sandbox and throws a timeout error

### Requirement: Size of what sandbox code writes

What the code of a `sandbox` step prints MUST go into files in the sandbox, because it would fill the server's memory otherwise. The handler MUST stop reading the result and each of these files at 2 MB. A larger result MUST fail the step once. A larger printed text MUST be left out of the error, and the error MUST say so.

#### Scenario: Result without end

- **WHEN** the code's result has more than 2 MB
- **THEN** the step fails once with the error `The code's result is larger than 2 MB`, and the rest of the result isn't read

#### Scenario: Code that prints without end and fails

- **WHEN** the code prints more than 2 MB and exits with code 1
- **THEN** the step's error names the exit code and says that the code printed too much to show

### Requirement: Condition step

The system SHALL provide a `condition` step type that evaluates a boolean expression (see "Condition expression language") against its input and selects one of exactly two branches. Config MUST include an expression string and `handles`, two labels: the true branch's, then the false branch's. The handler MUST return `{ "branch": handles[0] }` when the expression is true and `{ "branch": handles[1] }` when it is false. The `condition` type MUST be registered with `branches: true`.

#### Scenario: Condition evaluates true

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.85
- **THEN** the handler returns `{ "branch": "true" }`

#### Scenario: Condition evaluates false

- **WHEN** a condition step has handles `["true", "false"]`, expression `steps.scorer.score > 0.6`, and the input has `steps.scorer.score` = 0.3
- **THEN** the handler returns `{ "branch": "false" }`

#### Scenario: Custom handle names

- **WHEN** a condition step has handles `["pass", "fail"]` and its expression evaluates to false
- **THEN** the handler returns `{ "branch": "fail" }`

#### Scenario: Stored config with extra handles

- **WHEN** a condition step saved before this change has handles `["a", "b", "c"]` and its expression is true
- **THEN** the handler returns `{ "branch": "a" }` and the third handle is never chosen

### Requirement: Transform step

The system SHALL provide a `transform` step type that reshapes data between steps. Config MUST include a mapping object where keys are output field names and values are dot-path expressions. The handler MUST resolve each expression and construct the output object.

#### Scenario: Extract and rename fields

- **WHEN** a transform step has mapping `{ "text": "steps.llm.text", "model": "steps.llm.model" }`
- **THEN** the handler extracts those paths from input and returns `{ "text": "...", "model": "..." }`

### Requirement: Metric capture step

The system SHALL provide a `metric_capture` step type that records one or more evaluation metrics in a single step. Config MUST include a `metrics` object mapping metric names (keys) to dot-path expressions (values). The handler MUST resolve each path from input and return `{ "metrics": { "<name>": <resolved-value>, ... } }`. This is typically a terminal node in the graph.

#### Scenario: Capture single metric

- **WHEN** a metric_capture step has config `{ "metrics": { "accuracy": "steps.scorer.score" } }` and `steps.scorer.score` is 0.85
- **THEN** the handler returns `{ "metrics": { "accuracy": 0.85 } }`

#### Scenario: Capture multiple metrics

- **WHEN** a metric_capture step has config `{ "metrics": { "accuracy": "steps.scorer.score", "latency": "steps.llm.latencyMs" } }`
- **THEN** the handler returns `{ "metrics": { "accuracy": 0.85, "latency": 1200 } }`

### Requirement: Step registry extensibility

The system SHALL construct a walker `StepRegistry` at the application level and pass it to `createWalker()`. Adding a new step type SHALL only require: creating a handler function, and adding it to the registry object — the walker package does not need modification. Branching step types MUST set `branches: true`.

The pipevals-specific `StepDefinition` type (which includes `ports`) SHALL remain in pipevals, in a separate builder UI registry. The walker's `StepRegistry` needs only `handler`.

#### Scenario: Add a new step type

- **WHEN** a developer adds a new "webhook" step type to pipevals
- **THEN** they create the handler function, add it to the registry passed to `createWalker()`, and add port declarations to pipevals' local port registry — the walker package is unmodified

#### Scenario: Add a new branching step type

- **WHEN** a developer adds a "router" step type whose handler returns `{ "branch": "..." }`
- **THEN** they register it with `branches: true`, and the walker routes the router's outgoing edges by that branch

#### Scenario: Consumer in another project registers custom steps

- **WHEN** another project needs only `condition`, `transform`, and a custom `validator` step
- **THEN** they construct a registry with three entries and pass it to `createWalker()` — no unused handler code is loaded

### Requirement: Human review step registration

The system SHALL register a `human_review` entry in the builder UI step registry (the `StepDefinition` registry). The entry MUST include a handler function and port declarations. The `human_review` type MUST be added to `stepTypeEnum` and `pipelineNodeTypeEnum` in the database schema. The walker step registry passed to `createWalker()` SHALL NOT contain `human_review`; those nodes are executed by the hook adapter.

The handler in the UI registry SHALL be a no-op placeholder (throwing an error if called directly) because `human_review` execution is handled at the workflow level. The entry exists so that port declarations, default configs, and type validation work consistently with all other step types.

#### Scenario: Registry includes human review

- **WHEN** the builder UI step registry is loaded
- **THEN** it contains an entry for `human_review` with port declarations and a placeholder handler

#### Scenario: Walker registry excludes human review

- **WHEN** the walker step registry is loaded
- **THEN** it has entries for `ai_sdk`, `api_request`, `sandbox`, `condition`, `transform`, and `metric_capture`, and none for `human_review`

#### Scenario: Direct handler invocation throws

- **WHEN** the `human_review` handler is called directly (bypassing the workflow-level path)
- **THEN** it throws an error indicating that human_review must be executed at the workflow level

### Requirement: Condition expression language

A condition expression SHALL be parsed by a tokenizer and parser, never evaluated as code. It MUST support comparisons (`==`, `!=`, `>`, `<`, `>=`, `<=`), `&&`, `||`, `!`, parentheses, number and quoted string literals, `true`, `false`, `null`, and `steps.…` or `trigger.…` paths in dot or bracket form. A bare operand MUST be a boolean. A path that does not resolve MUST fail the step with a dot-path error.

#### Scenario: Combined conditions

- **WHEN** the expression is `steps.judge.object.score >= 4 && steps.judge.object.verdict == "pass"` and the judge returned score 4 and verdict "pass"
- **THEN** the expression is true

#### Scenario: Operator inside a string

- **WHEN** the expression is `steps.parse.op == ">="` and `steps.parse.op` is `">="`
- **THEN** the expression is parsed as one equality and is true

#### Scenario: Missing path

- **WHEN** the expression references `steps.judge.object.missing`
- **THEN** the step fails with a dot-path error naming that path

### Requirement: Condition operand types

Equality (`==`, `!=`) SHALL be strict, with no type coercion. Ordering comparisons MUST require two numbers or two strings, and `&&`, `||` and `!` MUST require booleans. Any other combination MUST fail the step without retrying, with a message naming both operand types and the expression.

#### Scenario: No coercion

- **WHEN** the expression is `steps.a.count == "1"` and `steps.a.count` is the number 1
- **THEN** the expression is false

#### Scenario: Mismatched types

- **WHEN** the expression is `steps.a.label > 0.5` and `steps.a.label` is a string
- **THEN** the step fails once, without retries, with an error saying a string cannot be compared with a number

### Requirement: API request destinations

The API request step SHALL only connect to public addresses over HTTPS. Plain HTTP MUST be allowed only for `localhost` outside production. A hostname that resolves to any loopback, private, link-local, carrier-grade NAT, multicast or metadata address MUST be refused without retrying, and the connection MUST use the address that was checked. Each redirect target, at most 5, MUST be checked the same way.

What the author writes is meant for the server in the step's URL. A redirect to another origin MUST carry only the `Accept`, `Accept-Language`, `Accept-Encoding` and `User-Agent` headers, and the others MUST NOT come back when a later redirect leads home. A redirect that would send the body to another origin MUST be refused without retrying, with an error that says where it leads and to use that address in the step.

#### Scenario: Metadata address
- **WHEN** the URL is `http://169.254.169.254/latest/meta-data`
- **THEN** the step fails without sending a request, naming the refused address

#### Scenario: Redirect to a private address
- **WHEN** a public URL answers with a redirect to `https://10.0.0.5/admin`
- **THEN** the step fails without following the redirect

#### Scenario: Redirect to another site
- **WHEN** a GET with the header `X-Api-Key` is answered with a redirect to another origin
- **THEN** that origin is asked without the header
- **AND** if its answer is an error status, the step's error names that origin and says that the step's headers were not sent there

#### Scenario: Redirect to another site with a body
- **WHEN** a POST with a body is answered with a 307 or 308 to `https://files.example.com/upload`
- **THEN** the step fails once, nothing is sent to `files.example.com`, and the error names that address

### Requirement: Run data in an API request's URL

A value that a template fills into the API request step's URL SHALL stay in the place of its reference, as the URL parser reads the address. It MUST NOT change the scheme, the host or the port, lead out of the path, or add parameters to the author's query. Where the URL begins with a value, or a value is its whole host, the author lets the data choose, and the value MUST go in unchanged, unless it leaves no host before the author's next `/`.

- Part of a host MUST take only letters, digits, `.`, `-` and `_`, and a port only digits. After a complete host, a value MUST be empty or begin with `/`, or, at the end of the URL, with `?` or `#`.
- In the path, `?`, `#` and `\` MUST be percent-encoded, and `/` and `%` MUST stay. A value that makes a segment `.` or `..`, by itself or with the text beside it, also percent-encoded, MUST be refused.
- In a query, `#` MUST be percent-encoded, `&` too in a parameter's value or name, and `=` in a name. A value that stands for whole parameters MUST keep its `&` and `=`.
- At the end of the URL, right after the host, a letter or a digit, a value that begins with `/`, `?` or `#` MUST keep its own query and fragment.

The author's own text MUST stay as it is, and it MUST count, with the secrets filled in, for where a value stands. A value that can't stay in its place MUST fail the step without retrying, with an error that names the reference and shows no secret. A URL MUST have at most 1,000 references and 1,000,000 characters.

#### Scenario: Value in the path
- **WHEN** the URL is `https://api.example.com/users/{{trigger.user}}/orders` and `user` is `ada?page=2`
- **THEN** the request asks `/users/ada%3Fpage=2/orders`

#### Scenario: Value that leads to another path
- **WHEN** the URL is `https://api.example.com/users/{{trigger.user}}/orders` and `user` is `..`
- **THEN** the step fails once without sending a request, and the error names `trigger.user`

#### Scenario: Value in the host
- **WHEN** the URL is `https://{{trigger.team}}.example.com/orders`
- **THEN** a `team` of `eu-1` asks `eu-1.example.com`, and one of `example.org/` fails the step once without sending a request

#### Scenario: Link to the next page
- **WHEN** the URL is `https://api.example.com{{steps.list.body.next}}` and `next` is `/orders?page=2`
- **THEN** the request asks `/orders?page=2` of `api.example.com`

### Requirement: API request limits and retries

The API request step SHALL abort after `timeoutMs` and when the response body exceeds 1 MB. The time limit MUST cover the name lookup, all redirects and the last byte of the body. A connection that closes before the answer is complete MUST count as a network error, also after a `101 Switching Protocols`. Network errors, timeouts, 429 and 5xx responses MUST be retried, honouring `Retry-After`. Other failures MUST fail without retrying. Requests other than GET MUST carry an `Idempotency-Key` header equal to the Workflow step id.

#### Scenario: Rate limited
- **WHEN** the API answers 429 with `Retry-After: 10`
- **THEN** the step is retried after about 10 seconds

#### Scenario: Retried POST
- **WHEN** a POST times out and is retried
- **THEN** both attempts carry the same `Idempotency-Key`

#### Scenario: Silent name server
- **WHEN** the name server never answers
- **THEN** the attempt times out after `timeoutMs` and is retried

#### Scenario: Answer that switches protocols
- **WHEN** the server answers `101 Switching Protocols`
- **THEN** the attempt fails at once and is retried

### Requirement: API request secrets

The API request step SHALL resolve `{{secrets.NAME}}` references in its URL, headers and body template, as described in "Secret references", and redact resolved values from its output and errors.

#### Scenario: Bearer token
- **WHEN** a header is `Authorization: Bearer {{secrets.SEARCH_KEY}}`
- **THEN** the request carries the secret's value and the saved step output never contains it
