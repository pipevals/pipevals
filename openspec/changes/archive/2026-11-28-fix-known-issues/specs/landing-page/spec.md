## MODIFIED Requirements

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
