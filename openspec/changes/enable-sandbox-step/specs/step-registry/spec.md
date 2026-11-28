## MODIFIED Requirements

### Requirement: Sandbox step

The system SHALL provide a `sandbox` step type that executes user-defined code in an isolated sandbox environment. Config MUST include runtime ("node" or "python"), code (string), and `timeout` in milliseconds (default 30000, at most 300000). The handler MUST pass the step's input to the code (see "Sandbox code contract") and return the code's result.

#### Scenario: Execute scoring code

- **WHEN** a sandbox step is configured with Node.js runtime and code that computes a similarity score from the input
- **THEN** the handler runs the code in the sandbox with input available, and returns the code's output

#### Scenario: Sandbox timeout

- **WHEN** sandbox execution exceeds the configured timeout
- **THEN** the handler kills the sandbox and fails once, without retrying, with a timeout error

## ADDED Requirements

### Requirement: Sandbox code contract

Node code SHALL export a default function and Python code SHALL define `main(input)`, sync or async. The step MUST write the input to a file, call the function through a fixed wrapper, and read its result from a file, so standard output does not affect the result. An object result MUST be returned as the step output and any other value as `{ "value": … }`.

#### Scenario: Logging does not break the result
- **WHEN** Node code logs to the console and returns `{ "score": 0.8 }`
- **THEN** the step output is `{ "score": 0.8 }`

#### Scenario: Missing default export
- **WHEN** Node code does not export a default function
- **THEN** the step fails once with an error asking for a default export

### Requirement: Sandbox isolation

The sandbox step SHALL deny network access unless `allowDomains` lists domains to allow. Environment variables from `env` MAY reference `{{secrets.NAME}}`, resolved as described in "Secret references", and resolved values MUST be redacted from output and errors.

#### Scenario: Network denied
- **WHEN** code without `allowDomains` fetches `https://example.com`
- **THEN** the request fails inside the sandbox

#### Scenario: Secret in the environment
- **WHEN** `env` maps `API_KEY` to `{{secrets.SCORER_KEY}}` and the code prints it
- **THEN** a failure message shows `[secret SCORER_KEY]` instead of the value

### Requirement: Sandbox failures and availability

The sandbox step SHALL run only when the deployment sets `SANDBOX_STEPS=enabled`. Errors in the user's code and timeouts MUST fail without retrying, with the last 4 KB of stderr and stdout. Failures to create a sandbox MUST be retried. The sandbox MUST be stopped whatever the outcome.

#### Scenario: Disabled deployment
- **WHEN** `SANDBOX_STEPS` is not `enabled` and a pipeline with a sandbox step runs
- **THEN** the step fails once, saying sandbox steps are disabled on this deployment

#### Scenario: Code throws
- **WHEN** the code throws an error
- **THEN** the step fails once with the error's stderr and no new sandbox is started
