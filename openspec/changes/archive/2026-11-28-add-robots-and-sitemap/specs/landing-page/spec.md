## ADDED Requirements

### Requirement: Crawler files
The site SHALL serve `/robots.txt` and `/sitemap.xml` for the canonical origin `https://www.pipevals.com`. The robots file MUST allow `/` for every user agent, disallow `/pipelines`, `/datasets`, `/settings`, `/api/` and `/lab`, and name the sitemap. The sitemap MUST list the public pages `/` and `/credits`.

#### Scenario: A crawler reads robots.txt
- **WHEN** a crawler requests `/robots.txt`
- **THEN** it gets rules for `User-Agent: *` that allow `/`, disallow the app, API and lab paths, and `Sitemap: https://www.pipevals.com/sitemap.xml`

#### Scenario: A crawler reads the sitemap
- **WHEN** a crawler requests `/sitemap.xml`
- **THEN** it lists `https://www.pipevals.com` and `https://www.pipevals.com/credits`
