# Design

## Storage

`org_secret(id, organization_id, name, ciphertext, iv, key_version, created_by, created_at, updated_at, last_used_at)` has a unique `(organization_id, name)`, and deleting the organization cascades. A value is encrypted with AES-256-GCM using a fresh 12-byte IV, and the organization id and the name are the additional authenticated data. So a ciphertext copied to another row or another organization fails to decrypt.

`SECRETS_ENCRYPTION_KEY` holds 32 random bytes, base64-encoded. `SECRETS_ENCRYPTION_KEY_PREVIOUS` is optional. When it is set, a value with an older `key_version` decrypts with the previous key and is re-encrypted with the current one on its next write. That makes rotation "set the new key, keep the old one until a script has rewritten every secret".

On Vercel both keys are Sensitive environment variables, so nobody can read them back from the dashboard or the CLI. Vercel KMS can't hold this key: it only signs JWTs and messages, and has no encrypt or decrypt operation. A cloud KMS that encrypts, such as AWS KMS or Google Cloud KMS, could wrap the key later. `key_version` already allows that change.

## References and resolution

- The syntax is `{{secrets.NAME}}`. It is kept apart from `steps.…` and `trigger.…` so the walker's dot-path resolver never sees a secret.
- Each step resolves references itself, inside its `"use step"` function, so values only exist in a step's memory.
- Only fields that say they accept secrets resolve them: API request URL, headers and body, and sandbox environment variables. Anywhere else, `{{secrets.X}}` stays literal text.
- An unknown name fails the step without retrying, with "Secret X is not defined in this organization".

## Redaction

`redactSecrets(value, resolved)` walks the step's output, or its error message and stack, and replaces every occurrence of a resolved value with `[secret NAME]` before the persistence adapter saves it. Values shorter than 4 characters aren't redacted, so a secret like `1` doesn't turn every "1" into `[secret …]`. The settings page warns that such short values aren't protected.

## Open questions

- **Previews.** Preview deployments share the production database (a known issue), so with the same key they can decrypt production secrets. Give previews their own database first, or use a different key there, which leaves production secrets unreadable on previews. Recommendation: a separate preview database.
