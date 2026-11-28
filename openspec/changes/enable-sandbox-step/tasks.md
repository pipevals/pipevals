# Tasks

## 1. Step

- [x] 1.1 Rewrite the sandbox handler: availability check, wrappers, result file, network policy, `env` secrets, abort timeout, error classes, `finally` stop; verified by handler tests with a fake sandbox, and by running both wrappers with a local `node` and `python3`
- [ ] 1.2 Run one Node and one Python step against a real sandbox with `SANDBOX_STEPS=enabled` (needs Vercel credentials, with the user)

## 2. Editor

- [x] 2.1 Update `SandboxFields` (templates, timeout, domains, env with secret menu, cost note) and the palette state; verified by component tests and in a browser

## 3. Verification

- [x] 3.1 `bun check`, `tsc --noEmit`, lint, tests and `next build` pass; `openspec validate enable-sandbox-step --strict` passes
