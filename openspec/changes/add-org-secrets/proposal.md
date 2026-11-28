# Proposal

## Why

The API request step sends headers such as `Authorization: Bearer …`, and the sandbox step will need environment variables. Today the only place for those values is the node config. That config is stored in plain text, copied into every run's graph snapshot, and shown to everyone in the organization, guests included, in the editor and the run viewer. Pipevals has no way to keep a credential out of a pipeline definition.

## What Changes

- **Organization secrets:**
  - A name (`[A-Z][A-Z0-9_]*`) and a value, stored encrypted with AES-256-GCM.
  - The key comes from the `SECRETS_ENCRYPTION_KEY` environment variable, and each value records its key version so the key can be rotated.
- **API:** `GET /api/secrets` lists names and timestamps, never values. `POST` creates a secret, `PUT /api/secrets/:name` replaces its value, and `DELETE` removes it.
- **Roles:** owners and admins manage secrets. Members can list the names so they can reference them, and guests get no access.
- **Settings → Secrets:** a page modelled on API keys. A value can be set or replaced, but is never shown again.
- **References:** steps write `{{secrets.NAME}}` in the fields that accept secrets. The reference, not the value, is what is stored in node configs, snapshots and step inputs.
- **Server-only resolution:** `resolveSecrets(organizationId, names)` resolves references inside the step that uses them, and records each secret's last use.
- **Redaction:** before a step's output or error is saved, any resolved secret value in it is replaced with `[secret NAME]`.

## Capabilities

### New Capabilities
- `org-secrets`: storage, encryption, the API, references and redaction.

### Modified Capabilities
- `api-key-management-ui`: the settings sidebar gains "Secrets".

## Impact

- A new `org_secret` table and migration, `lib/secrets.ts`, `app/api/secrets/**`, `app/settings/secrets/page.tsx` and the settings sidebar.
- A new required environment variable, `SECRETS_ENCRYPTION_KEY`, in local `.env` and on Vercel. Until it is set, secrets are refused, and nothing else changes.
- No step uses secrets yet. The API request and sandbox changes do.
