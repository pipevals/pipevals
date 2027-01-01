# request-bodies Specification

## Purpose
Read the JSON that an API route receives in one place, so that a value which the app can't show later is refused before it is stored.

## Requirements

### Requirement: JSON in a request has at most 100 levels
Every API route that reads JSON from its request SHALL refuse a body in which more than 100 objects and arrays lie inside each other, with status 400 and the error `JSON may be nested at most 100 levels deep`. It MUST NOT store anything from such a body. The body itself counts as the first level when it is an object or an array.

#### Scenario: Body with 101 levels
- **WHEN** a request's JSON has 101 objects and arrays inside each other, as an item of a dataset, a run's trigger, a step's settings, a template or a review
- **THEN** the system returns 400 with the error and stores nothing

#### Scenario: Body with 100 levels
- **WHEN** a request's JSON has 100 objects and arrays inside each other and is valid otherwise
- **THEN** the system accepts it

### Requirement: Body that isn't JSON
A route that needs a body SHALL return 400 when the body is missing or isn't JSON. `POST /api/pipelines/:id/runs` needs none, and MUST take such a body as `{}`.

#### Scenario: Text in place of JSON
- **WHEN** a client sends `not JSON` to create a pipeline, save one or create a template
- **THEN** the system returns 400 with an error, and not 500

#### Scenario: Run without a body
- **WHEN** a client starts a run without a body, and the pipeline's trigger schema has no keys
- **THEN** the run starts with `{}` as its trigger
