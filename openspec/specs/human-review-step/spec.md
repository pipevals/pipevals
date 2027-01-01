# human-review-step Specification

## Purpose
Define the human_review step type, which suspends a run until human reviewers have scored its output.

## Requirements

### Requirement: Human review step config schema

The system SHALL define a `HumanReviewConfig` type with the following fields:
- `type`: literal `"human_review"`
- `display`: a `Record<string, string>` mapping display labels to dot-path expressions referencing upstream step outputs or trigger values
- `rubric`: an array of `RubricField` objects defining the scoring form
- `requiredReviewers`: a positive integer up to 100 (default 1) specifying how many people must submit a review before the step completes

`RubricField` SHALL be a discriminated union with four variants:
- `{ name: string; type: "rating"; min: number; max: number; label?: string }` — numeric rating scale
- `{ name: string; type: "boolean"; label: string }` — yes/no toggle
- `{ name: string; type: "text"; label?: string; placeholder?: string }` — freeform text
- `{ name: string; type: "select"; label?: string; options: string[] }` — dropdown selection

Each rubric field's `name` MUST be unique within the rubric array. A rubric MUST NOT have more than 10,000 scores and options, counted over all of its fields; a field without any counts as one.

#### Scenario: Valid human review config

- **WHEN** a `human_review` node is configured with `display: { "AI Response": "steps.llm.text" }`, `rubric: [{ name: "accuracy", type: "rating", min: 1, max: 5 }]`, and `requiredReviewers: 2`
- **THEN** the config is accepted as valid

#### Scenario: Default required reviewers

- **WHEN** a `human_review` node is created with no `requiredReviewers` specified
- **THEN** the default value is 1

### Requirement: Human review step handler

The system SHALL implement the `human_review` suspension logic via a `HookAdapter` provided to `createWalker()`, rather than hardcoding it in the walker's orchestration loop.

Pipevals' `HookAdapter` implementation SHALL:
1. Return `true` from `shouldSuspend()` for nodes with `type === "human_review"`
2. Implement `executeSuspendable()` with the existing three-phase logic:
   - Phase 1 (`"use step"`): Record step as `awaiting_review`, check the rubric and the number of reviewers, resolve display data, create task records in the `tasks` table, update run status to `awaiting_review`
   - Phase 2 (workflow level): Create N hooks via `defineHook().create()`, await all with `Promise.all` (workflow suspends)
   - Phase 3 (`"use step"`): Aggregate reviewer scores, record step as `completed`, update run status to `running`, and make each task show the review that the run used

The step output SHALL remain identical: `{ reviews: [...], scores: { ... } }` with mean aggregation for rating fields.

A rubric with a value of a kind that the review page can't show MUST fail the step before it creates a task, because nobody could send the review and the run would never end. The step MUST NOT be retried then, and its error MUST say how to correct the rubric. A rubric MUST NOT be refused only because it differs from `RubricField`.

A step that asks for more than 100 reviewers MUST fail in the same way, before it makes a list of them, and its error MUST say how to lower the number. So MUST a step whose rubric has more than 10,000 scores and options, because the review page draws all of them; its error MUST say to narrow the ratings or shorten the choices. And so MUST a step whose rubric and display data have more than 2 MB, or more than 20 MB for all its reviewers together, because each reviewer's task keeps its own copy.

#### Scenario: Single reviewer completes review

- **WHEN** a `human_review` step with `requiredReviewers: 1` is reached and the reviewer submits `{ accuracy: 4, notes: "Good" }`
- **THEN** the hook adapter's `executeSuspendable` returns `{ reviews: [{ reviewerId: "user_1", reviewerIndex: 0, scores: { accuracy: 4 } }], scores: { accuracy: 4 } }`

#### Scenario: Multiple reviewers complete reviews

- **WHEN** a `human_review` step with `requiredReviewers: 3` is reached and three reviewers submit accuracy scores of 4, 5, and 3
- **THEN** `executeSuspendable` returns only after all three submit, with `scores: { accuracy: 4 }` (mean)

#### Scenario: A review arrives although its submission failed

- **WHEN** a review resumes the workflow, but its submission was answered with an error, so its task is still `pending` or has another answer by the time the step ends
- **THEN** the step's output has the review that arrived, and its task is `completed` with that review's response and reviewer

#### Scenario: Workflow suspends until reviews arrive

- **WHEN** a `human_review` step creates its hooks and no reviewer has submitted yet
- **THEN** the workflow remains suspended inside `executeSuspendable` and no downstream nodes execute

#### Scenario: Rubric that can't be shown

- **WHEN** a `human_review` step is reached whose stored `rubric` is a text, or has a select field whose `options` are not a list
- **THEN** no task is created, the step and the run fail, and the step's error says to correct the rubric in the editor and deploy the pipeline again

#### Scenario: Too many scores and options

- **WHEN** a `human_review` step is reached whose stored `rubric` has a rating from 1 to 10,001, or from `"1"` to `"10001"`, or a rating of 5,000 scores and a choice of 5,001 options
- **THEN** no task is created, the step and the run fail, and the step's error says to narrow the ratings or shorten the choices in the editor and deploy the pipeline again

#### Scenario: More than 100 reviewers

- **WHEN** a `human_review` step is reached whose stored `requiredReviewers` is 101, or the text `"101"`
- **THEN** no task is created, the step and the run fail, and the step's error says to lower the number in the editor and deploy the pipeline again

#### Scenario: More to show than a task may keep

- **WHEN** a `human_review` step with one reviewer is reached whose display data has more than 2 MB
- **THEN** no task is created, the step and the run fail, and the step's error says to show less

### Requirement: Human review hook adapter is pipevals-specific

The `HookAdapter` implementation for human review SHALL remain in the pipevals codebase, not in the extracted walker package. It depends on pipevals' `tasks` table, `pipelineRuns` table, `reviewHook` definition, and `aggregateReviews` logic — all of which are pipevals-specific.

The walker package SHALL only define the `HookAdapter` interface. The implementation is the consumer's responsibility.

#### Scenario: Another project implements a different suspendable step

- **WHEN** another project needs an `approval_gate` step that suspends until a manager approves
- **THEN** they implement `HookAdapter` with `shouldSuspend` returning true for `approval_gate` nodes, and `executeSuspendable` creating a single hook that resumes on manager action — no changes to the walker package

#### Scenario: Pipevals upgrades walker package

- **WHEN** pipevals upgrades to a new version of the walker package
- **THEN** the `HookAdapter` implementation in pipevals continues to work as long as the `HookAdapter` interface is unchanged

### Requirement: Human review step port declarations

The system SHALL register the `human_review` step type in the port registry with:
- Input ports: one `additive` port on the `display` config field (allowing upstream connections to populate display mappings)
- Output ports: one output port with key `scores` (referencing the aggregated scores object)

#### Scenario: Auto-wire upstream to display

- **WHEN** a user draws an edge from an `ai_sdk` node labeled "llm" to a `human_review` node
- **THEN** the auto-wire system adds an entry to the `display` config: `{ "": "steps.llm.text" }`

#### Scenario: Downstream references aggregated scores

- **WHEN** a `metric_capture` node is downstream of a `human_review` node labeled "review"
- **THEN** the dot-path `steps.review.scores` resolves to the aggregated scores object

### Requirement: Human review default config

The system SHALL define a default config for the `human_review` step type: `{ type: "human_review", display: {}, rubric: [], requiredReviewers: 1 }`.

#### Scenario: New human review node gets default config

- **WHEN** a user drags a `human_review` node from the palette onto the canvas
- **THEN** the node is created with an empty display mapping, empty rubric, and requiredReviewers set to 1
