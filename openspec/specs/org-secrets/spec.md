# org-secrets Specification

## Purpose

Let an organization store credentials, such as API keys, encrypted, and let steps use them by reference without the values appearing in configs, run data, outputs or errors.

## Requirements

### Requirement: Secret storage
The system SHALL store organization secrets in an `org_secret` table with a name unique within the organization. A name MUST match `[A-Z][A-Z0-9_]*`. A value MUST be encrypted with AES-256-GCM using the `SECRETS_ENCRYPTION_KEY`, a fresh IV, and the organization id and name as additional authenticated data. Plaintext values MUST NOT be stored or logged.

#### Scenario: Ciphertext moved to another organization
- **WHEN** a secret's ciphertext is copied into a row of another organization
- **THEN** decrypting it fails

#### Scenario: Key not configured
- **WHEN** `SECRETS_ENCRYPTION_KEY` is not set and an admin creates a secret
- **THEN** the API returns 503 saying secrets are not configured, and nothing is stored

### Requirement: Secrets API
The system SHALL expose `GET /api/secrets` (names, created and updated times, last use), `POST /api/secrets` (name and value), `PUT /api/secrets/:name` (new value) and `DELETE /api/secrets/:name`. Responses MUST never include a value. Owners and admins MAY write. Members MAY only list, and guests MUST get 403. This doesn't keep a value from members: whoever may edit a pipeline can use every secret of the organization in a step, and can have that step send it to an address of their choice.

#### Scenario: Member lists secrets
- **WHEN** a member calls `GET /api/secrets`
- **THEN** the response lists each secret's name and timestamps, without values

#### Scenario: Member tries to create a secret
- **WHEN** a member calls `POST /api/secrets`
- **THEN** the API returns 403

### Requirement: Secret references
A step field that accepts secrets SHALL resolve `{{secrets.NAME}}` inside the step, at run time, from the run's organization. Only references written in the step's config MUST resolve: a reference arriving in run data MUST stay text, even when the config references the same secret, and a secret's value MUST NOT be read as a template. Configs, graph snapshots and step inputs MUST keep the reference, not the value. An unknown name MUST fail the step without retrying.

#### Scenario: Header with a secret
- **WHEN** an API request header is `Bearer {{secrets.SEARCH_KEY}}`
- **THEN** the request is sent with the secret's value, and the stored config and snapshot still show `{{secrets.SEARCH_KEY}}`

#### Scenario: Reference in run data
- **WHEN** a config's header uses `{{secrets.SEARCH_KEY}}` and its body takes `trigger.q`, and a run's trigger has `q` = `{{secrets.SEARCH_KEY}}`
- **THEN** the header carries the secret's value and the body carries the text `{{secrets.SEARCH_KEY}}`

#### Scenario: Unknown secret
- **WHEN** a step references `{{secrets.MISSING}}`
- **THEN** the step fails once with "Secret MISSING is not defined in this organization"

### Requirement: Secret redaction
Before a step's output or error is saved, the system SHALL replace each resolved secret value of 4 or more characters with `[secret NAME]`, in string values and object keys. It MUST find the value as written, without the space around it, as a request's URL or a form carries it, and, for JSON or a number, as JavaScript prints it. It MUST find each of these also where the text escapes some of its characters, as JSON, JavaScript, a URL or HTML allow, such as `\/`, `\u003c`, `%2f` or `&#x26;`, and where up to four such escapes lie inside each other. The text around a match MUST stay as written, and matches that overlap MUST become one label. A whole number, also one written in hexadecimal, octal or binary, MUST be found in decimal with all its digits too. A form with fewer than 4 characters MUST stay. Each number equal to a secret MUST be replaced as well, but not a number that only contains its digits. One that prints in fewer than 4 characters is replaced only when the secret is written in decimal. The status code of an API response is the step's own and MUST stay a number. A label MUST NOT be searched for other secrets, so labels never nest. Text that is shortened for an error message MUST be redacted before it is shortened.

When a secret is JSON, the value it reads as MUST be replaced too. An equal array, or an object with the same entries in any order, becomes the label. An object that has more entries than the secret's keeps those, and each of the secret's entries becomes the label. The text inside a quoted JSON string is replaced like the secret itself. `true`, `false`, `null` and empty objects and arrays MUST stay. An object with only some of the secret's entries MUST stay as well: a field such as `"region": "us-east-1"` also occurs in honest answers, and later steps read the output.

#### Scenario: Echoed secret
- **WHEN** an API echoes the request's `Authorization` header in its response body
- **THEN** the saved output shows `Bearer [secret SEARCH_KEY]`

#### Scenario: Secret in the request's URL
- **WHEN** an API returns the request's URL, which carries the secret `it's-a-key` as `it%27s-a-key`
- **THEN** the saved output shows `[secret SEARCH_KEY]` in its place

#### Scenario: Secret in another program's spelling
- **WHEN** an API returns the secret `SEARCH_KEY`, whose value is `a/key&1`, inside a text as `a\/key\u00261` or as `a/key&amp;1`
- **THEN** the saved output shows `[secret SEARCH_KEY]` in its place, and the rest of the text as the API wrote it

#### Scenario: Secret returned as a number
- **WHEN** an API returns the secret `PIN`, whose value is `987654321`, as the JSON number `987654321`
- **THEN** the saved output shows the text `[secret PIN]` in its place

#### Scenario: Secret that prints shorter as a number
- **WHEN** an API returns the secret `PIN`, whose value is `0042`, as the JSON number `42`
- **THEN** the saved output shows the text `[secret PIN]` in place of every number 42

#### Scenario: Hexadecimal secret returned in decimal
- **WHEN** an API returns the secret `KEY`, whose value is `0xdeadbeef`, as the JSON number `3735928559` or inside a text
- **THEN** the saved output shows `[secret KEY]` in its place

#### Scenario: JSON secret returned as an object
- **WHEN** an API returns the secret `SERVICE_KEY`, whose value is `{"user":"scorer","password":"…"}`, as an object inside its answer
- **THEN** the saved output shows the text `[secret SERVICE_KEY]` in place of that object

#### Scenario: JSON secret among other fields
- **WHEN** sandbox code returns `user` and `password` of that secret next to its own field `score`
- **THEN** `user` and `password` each show `[secret SERVICE_KEY]`, and `score` keeps its value

#### Scenario: Secret across a cut
- **WHEN** an error response echoes a secret across the point where the error message is cut short
- **THEN** the saved error holds no part of the secret

### Requirement: Secrets settings page
The system SHALL provide `/settings/secrets`, listing secret names with their created, updated and last-used times. Owners and admins MUST be able to add a secret, replace a value, and delete a secret after confirming. A value MUST be write-only: the page never shows it again after saving. The page MUST say that everybody who can edit a pipeline can use every secret and can send its value elsewhere, so that an organization stores only what all of them may know.

#### Scenario: Replace a value
- **WHEN** an admin replaces the value of `SEARCH_KEY`
- **THEN** the list shows a new updated time, and no value is shown
