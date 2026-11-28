# Tasks

## 1. Crawler files

- [x] 1.1 Add `SITE_URL`, `app/robots.ts` and `app/sitemap.ts`; verified by tests of both functions and by `curl` against a production build

## 2. Verification

- [x] 2.1 `bun check`, `bun fmt --check`, `bun run test` and `next build` pass; `openspec validate add-robots-and-sitemap --strict` passes

## Workflow follow-up

- Archive with `openspec archive add-robots-and-sitemap` once the tasks are done.
