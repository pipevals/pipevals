# credits-page Specification

## Purpose
Credit the open-source projects Pipevals is built on, at a public `/credits` page that plays the credits as an animated terminal session.

## Requirements

### Requirement: Credits route
The system SHALL serve a public page at `/credits` titled "Credits" that requires no sign-in. The page MUST show a header with a home link to `/` and links to Pipelines, Datasets, and Settings, above a full-height terminal view of the credits.

#### Scenario: Open credits without signing in
- **WHEN** a visitor who is not signed in opens `/credits`
- **THEN** the page renders the header and the terminal view without redirecting

### Requirement: Terminal credits playback
The page SHALL type the command `pipevals --credits`, then reveal output lines one at a time: a short scan preamble, then the credit tiers in order (Starring, Co-Starring, Featuring, Supporting Cast, Crew, Special Thanks), an author line, and closing comment lines. It MUST end with a blinking cursor. The credits list is static, hand-maintained data.

#### Scenario: Playback order
- **WHEN** the page loads
- **THEN** the command types out first, followed by the preamble, the six tier headings in order with their entries, the author line, and the closing lines

### Requirement: Credit entry links
Each credit entry SHALL be shown as `<name> ··· <role>`, and the name MUST link to the project's website, opening in a new tab.

#### Scenario: Open a credited project
- **WHEN** a visitor clicks "Next.js" in the Starring tier
- **THEN** `https://nextjs.org` opens in a new tab

### Requirement: Playback control by scrolling
While output is being revealed, scrolling down (mouse wheel or touch drag) SHALL reveal 3 more lines per step, and scrolling up SHALL hide 3 lines per step. Each scroll MUST pause automatic reveal for 2 seconds. The view MUST follow new lines unless the visitor has scrolled away from the bottom.

#### Scenario: Speed up by scrolling
- **WHEN** a visitor scrolls down during playback
- **THEN** more lines appear immediately and automatic reveal resumes 2 seconds after the last scroll

#### Scenario: Status bar
- **WHEN** the credits are playing
- **THEN** a bar below the terminal shows "<visible>/<total> lines" and the hint "scroll to control speed", adding "scroll down to follow" when the visitor has scrolled away from the bottom
