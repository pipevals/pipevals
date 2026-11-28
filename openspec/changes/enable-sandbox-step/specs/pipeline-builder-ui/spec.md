## ADDED Requirements

### Requirement: Sandbox config panel
The sandbox config panel SHALL show the runtime, a code editor that starts from the runtime's template (a default export for Node, `def main(input)` for Python), a timeout, allowed domains, and environment variables with a secret menu. It MUST state that each run starts a billable sandbox. When `SANDBOX_STEPS` is not enabled, the palette MUST show Sandbox as unavailable on this deployment.

#### Scenario: Switch runtime
- **WHEN** a user switches an untouched sandbox node from Node.js to Python
- **THEN** the code field shows the Python template

#### Scenario: Disabled deployment
- **WHEN** `SANDBOX_STEPS` is not enabled
- **THEN** the palette shows Sandbox as unavailable and it cannot be dragged onto the canvas
