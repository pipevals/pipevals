# landing-page Specification

## Purpose
Present Pipevals to visitors at `/`: what it is, how it plugs into existing LLM code, what the platform does, which problems it solves and which templates it ships, with links to the repository, the demo app and the credits.

## Requirements

### Requirement: Section order
The landing page at `/` SHALL be public and SHALL render, top to bottom: the navigation bar, the hero, the API integration section, "The platform." section, the problem cards, the templates showcase, and the footer.

#### Scenario: Page structure
- **WHEN** a visitor who is not signed in opens `/`
- **THEN** the page renders without redirecting and shows the sections in that order

### Requirement: Navigation bar
The landing page SHALL display a fixed navigation bar with the Pipevals logo mark and "Pipevals" wordmark linking to `/` on the left, and on the right a "GitHub" link to `https://github.com/pipevals/pipevals` that opens in a new tab and a "Demo" link to `/pipelines`. The bar MUST NOT show a "Sign In" link.

#### Scenario: Navigation links
- **WHEN** the landing page loads
- **THEN** the nav bar shows the logo and "Pipevals" wordmark, a "GitHub" link to `https://github.com/pipevals/pipevals`, and a "Demo" link to `/pipelines`

#### Scenario: GitHub opens in a new tab
- **WHEN** a visitor clicks "GitHub"
- **THEN** the repository opens in a new browser tab

### Requirement: Hero section
The hero SHALL display the headline "Pipevals is the pipeline builder for evaluation-driven AI development.", the line "Evaluate any model, any prompt, any pipeline. Track quality over time.", and a "Get Started" button linking to `https://github.com/pipevals/pipevals` in a new tab. The hero MUST NOT display a quote.

#### Scenario: Hero content
- **WHEN** the landing page loads
- **THEN** the hero shows the headline, the supporting line, and the "Get Started" button, and no quotation

#### Scenario: Call to action
- **WHEN** a visitor clicks "Get Started"
- **THEN** the GitHub repository opens in a new tab

### Requirement: API integration section
The page SHALL show a section headed "Evaluate in-line, without changing your stack." with a terminal-style window comparing "Your LLM Call" with "+ Pipevals Evaluation". The second panel adds an HTTP POST to `/api/pipelines/{ID}/runs` with an `x-api-key` header and a JSON body holding the prompt and the model response. A Python / Node.js toggle MUST switch both panels, with Python selected first.

#### Scenario: Default language
- **WHEN** the landing page loads
- **THEN** the comparison shows the Python example, whose added lines POST to `/api/pipelines/{ID}/runs` with an `x-api-key` header

#### Scenario: Switch to Node.js
- **WHEN** a visitor selects "Node.js"
- **THEN** both panels show the Node.js version, using `fetch` for the added POST request

### Requirement: Integration snippet animation
In the "+ Pipevals Evaluation" panel, the added lines SHALL type out character by character when the section loads or the language changes. While typing, a "Skip" control MUST show the full snippet at once; when typing is finished, a "Replay" control MUST restart the animation.

#### Scenario: Skip typing
- **WHEN** the snippet is still typing and the visitor clicks "Skip"
- **THEN** the complete snippet is shown immediately and the control changes to "Replay"

#### Scenario: Replay
- **WHEN** the snippet has finished typing and the visitor clicks "Replay"
- **THEN** the added lines type out again from the start

### Requirement: Platform section
The page SHALL show a section headed "The platform." with three numbered items: "01 Visual Pipeline Builder", "02 Durable Execution Engine", and "03 Metrics Dashboard". Each item MUST show a short description next to a muted, looping, autoplaying demo video: `/demo/build.mov`, `/demo/run.mov`, and `/demo/measure.mov` respectively. The "03 Metrics Dashboard" description MUST describe only what the metrics page shows: its stat cards (pass rate, average score, run duration) and metric trends across runs and eval runs. It MUST NOT advertise views the metrics page does not have, such as score distributions or step durations.

#### Scenario: Three platform items
- **WHEN** the visitor scrolls to "The platform."
- **THEN** three items numbered 01, 02 and 03 are shown, each with a title, a description, and a demo video

#### Scenario: Demo videos play inline
- **WHEN** the platform section is rendered
- **THEN** each video plays muted and inline and loops without user interaction

#### Scenario: Metrics Dashboard description
- **WHEN** the visitor reads item "03 Metrics Dashboard"
- **THEN** it displays: "See where quality stands and where it's headed. Pass rate, average score, and run duration at a glance, plus metric trends across runs and eval runs — all populated automatically from your pipeline runs."

#### Scenario: No views the metrics page lacks
- **WHEN** the visitor reads item "03 Metrics Dashboard"
- **THEN** the description does not mention score distributions or step durations

### Requirement: Problem cards
The landing page SHALL display three problem cards in a row after the platform section, each highlighting a distinct pain point that Pipevals solves.

#### Scenario: Three problem cards displayed
- **WHEN** the landing page loads
- **THEN** three cards are visible with titles "The Vibe Check", "The Compound Error", and "The Eval Gap"

#### Scenario: The Vibe Check card content
- **WHEN** the user views the first problem card
- **THEN** it displays: "Most teams evaluate AI by eyeballing results. It works until it doesn't — and you won't know when it stops working."

#### Scenario: The Compound Error card content
- **WHEN** the user views the second problem card
- **THEN** it displays: "95% accuracy per step sounds great. Over 10 steps, that's 60% accuracy overall. The pipeline is only as good as its weakest link."

#### Scenario: The Eval Gap card content
- **WHEN** the user views the third problem card
- **THEN** it displays: "Everyone agrees you need evaluation pipelines. Somehow, you're still expected to build them from scratch."

### Requirement: Templates showcase
The page SHALL display a section headed "Start in minutes, not sprints." with cards for the two seed templates, each showing the template's flow and a one-line description.

#### Scenario: AI-as-a-Judge template
- **WHEN** the user views the templates section
- **THEN** a card for "AI-as-a-Judge" shows the flow Trigger → Generator → Judge → Metrics and the description "Score any model's output with an LLM judge."

#### Scenario: Model A/B Comparison template
- **WHEN** the user views the templates section
- **THEN** a card for "Model A/B Comparison" shows the flow Trigger → Model A / Model B → Collect Responses → Judge → Metrics and the description "Compare two models head to head."

### Requirement: Footer
The landing page SHALL display a minimal footer with the text "Pipevals", a "MIT License" link to the repository's license, and a "Credits" link to `/credits`.

#### Scenario: Footer content
- **WHEN** the landing page loads
- **THEN** the footer shows "Pipevals", a "MIT License" link, and a "Credits" link

#### Scenario: Credits link
- **WHEN** a visitor clicks "Credits" in the footer
- **THEN** the browser navigates to `/credits`

### Requirement: Separate visual identity
The landing page SHALL use a visual identity distinct from the authenticated app, scoped to the landing page only.

#### Scenario: Landing page typography
- **WHEN** the landing page renders
- **THEN** headlines use Plus Jakarta Sans and body text uses JetBrains Mono, loaded via `next/font/google`

#### Scenario: Landing page color scheme
- **WHEN** the landing page renders
- **THEN** the page uses a dark background with a dot-grid pattern and electric blue (`#00F0FF`) as the accent color

#### Scenario: Problem card styling
- **WHEN** the landing page renders
- **THEN** problem cards use pastel background colors (blue, yellow, green) with slight rotation and hover effects in a sticky-note style

#### Scenario: App design tokens unaffected
- **WHEN** authenticated app routes render (e.g., `/pipelines`)
- **THEN** they continue to use Geist fonts, shadcn/ui tokens, and existing color variables without any changes

### Requirement: Crawler files
The site SHALL serve `/robots.txt` and `/sitemap.xml` for the canonical origin `https://www.pipevals.com`. The robots file MUST allow `/` for every user agent, disallow `/pipelines`, `/datasets`, `/settings`, `/api/` and `/lab`, and name the sitemap. The sitemap MUST list the public pages `/` and `/credits`.

#### Scenario: A crawler reads robots.txt
- **WHEN** a crawler requests `/robots.txt`
- **THEN** it gets rules for `User-Agent: *` that allow `/`, disallow the app, API and lab paths, and `Sitemap: https://www.pipevals.com/sitemap.xml`

#### Scenario: A crawler reads the sitemap
- **WHEN** a crawler requests `/sitemap.xml`
- **THEN** it lists `https://www.pipevals.com` and `https://www.pipevals.com/credits`
