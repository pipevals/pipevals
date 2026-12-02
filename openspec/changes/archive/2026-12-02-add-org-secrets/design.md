# Design

## Storage

`org_secret(id, organization_id, name, ciphertext, iv, key_version, created_by, created_at, updated_at, last_used_at)` has a unique `(organization_id, name)`, and deleting the organization cascades. A value is encrypted with AES-256-GCM using a fresh 12-byte IV, and the organization id and the name are the additional authenticated data. So a ciphertext copied to another row or another organization fails to decrypt.

`SECRETS_ENCRYPTION_KEY` holds 32 random bytes, base64-encoded. A row's `key_version` is the first 16 hex characters of the key's SHA-256, which names the key without revealing it. `SECRETS_ENCRYPTION_KEY_PREVIOUS` is optional. When it is set, a value with an older `key_version` decrypts with the previous key and is re-encrypted with the current one on its next write. That makes rotation "set the new key, keep the old one until a script has rewritten every secret".

On Vercel both keys are Sensitive environment variables, so nobody can read them back from the dashboard or the CLI. Vercel KMS can't hold this key: it only signs JWTs and messages, and has no encrypt or decrypt operation. A cloud KMS that encrypts, such as AWS KMS or Google Cloud KMS, could wrap the key later. `key_version` already allows that change.

## References and resolution

- The syntax is `{{secrets.NAME}}`. It is kept apart from `steps.…` and `trigger.…` so the walker's dot-path resolver never sees a secret.
- Each step resolves references itself, inside its `"use step"` function, so values only exist in a step's memory.
- Only fields that say they accept secrets resolve them: API request URL, headers and body, and sandbox environment variables. Anywhere else, `{{secrets.X}}` stays literal text.
- An unknown name fails the step without retrying, with "Secret X is not defined in this organization".

## Modules

`lib/secrets/crypto.ts` holds the keys and AES-GCM, `lib/secrets/references.ts` finds, substitutes and redacts references with no server dependencies, and `lib/secrets/store.ts` reads and writes the table and resolves secrets. The API routes share their checks in `lib/api/secrets.ts`.

## Redaction

`redactSecrets(value, resolved)` walks the step's output, and `redactError` its error message, stack and cause, replacing every occurrence of a resolved value with `[secret NAME]`. The step does this itself, before it returns or throws, because Workflow also records a step's return value and error in its event log, not just the persistence adapter. Values shorter than 4 characters aren't redacted, so a secret like `1` doesn't turn every "1" into `[secret …]`. The settings page warns that such short values aren't protected.

## Previews

Preview deployments share the production database today, so with the production key they could decrypt production secrets. Before this ships, previews get their own database, a Neon branch of production, and their own `SECRETS_ENCRYPTION_KEY`. Preview builds then also stop running migrations against production.
