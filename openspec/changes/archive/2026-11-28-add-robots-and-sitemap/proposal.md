# Proposal

## Why

Production's request logs for 2026-11-27 to 28 show no server errors. The most common 404s are crawlers asking for `/robots.txt` (six times, Google among them) and `/sitemap.xml`. Without a robots file, crawlers may wander into the app's signed-in routes and API, which only redirect or refuse them.

## What Changes

- `app/robots.ts` serves `/robots.txt`: it allows the public pages, disallows the signed-in app (`/pipelines`, `/datasets`, `/settings`), `/api/` and `/lab`, and points to the sitemap.
- `app/sitemap.ts` serves `/sitemap.xml` with the two public pages: `/` and `/credits`.
- Both use the canonical `https://www.pipevals.com`, now `SITE_URL` in `lib/app-hosts.ts`; `pipevals.com` already redirects there.

## Capabilities

### New Capabilities

### Modified Capabilities
- `landing-page`: adds the crawler files for the public site.

## Impact

- New `app/robots.ts` and `app/sitemap.ts`, `SITE_URL` in `lib/app-hosts.ts`, and tests. No change to any page.
