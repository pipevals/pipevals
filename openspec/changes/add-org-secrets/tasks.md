# Tasks

## 1. Storage and API

- [ ] 1.1 Add the `org_secret` table and migration; verified by a migration test against PGlite
- [ ] 1.2 Add `lib/secrets.ts` (encrypt, decrypt with key versions, `resolveSecrets`, `redactSecrets`); verified by unit tests, including AAD tampering and key rotation
- [ ] 1.3 Add `/api/secrets` routes with owner/admin writes, member listing and guest 403; verified by API tests

## 2. Settings

- [ ] 2.1 Add `/settings/secrets` and the sidebar link; verified by component tests and in a browser

## 3. Verification

- [ ] 3.1 `bun check`, `tsc --noEmit`, lint, tests and `next build` pass; `openspec validate add-org-secrets --strict` passes
- [ ] 3.2 Give Preview deployments their own database (a Neon branch) before deploying; verified by a preview build migrating the branch, not production
- [ ] 3.3 Set `SECRETS_ENCRYPTION_KEY` locally and on Vercel, with a different key for Preview
