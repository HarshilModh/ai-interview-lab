# Spec Delta

## ADDED Requirements

### Requirement: Feedback links to events
The report shown to the candidate SHALL link each scored area, each suggestion and each fixed ticket to the events that decided it. Clicking a link SHALL open the replay at the first of those events.

#### Scenario: Unchecked paste
- **WHEN** Checking the AI scored 2 because the paste at event 31 was not followed by a test run
- **THEN** the area and its suggestion link to event 31, and clicking either opens the replay at event 31

#### Scenario: Fixed ticket
- **WHEN** ticket T2 was first fixed by the test run at event 48
- **THEN** T2 links to event 48

#### Scenario: Shipped planted flaw
- **WHEN** a planted flaw was kept in the final code
- **THEN** Checking the AI links to that flaw's event

#### Scenario: Area with nothing to point at
- **WHEN** Reproduce before fixing scored 1 because no test was run before Finish
- **THEN** the area links to the finish event

### Requirement: Links do not change the report
Feedback links SHALL be worked out from the stored log each time the report is read. They MUST NOT be written into the saved report files and MUST NOT change any score, the band, the suggestions or the rules version. A report saved before links existed SHALL also be shown with links.

#### Scenario: Saved files unchanged
- **WHEN** an attempt ends and its report is read with links
- **THEN** the saved machine-readable and readable report files contain no links

#### Scenario: Older report
- **WHEN** a report saved under rules version 2 is read
- **THEN** it is returned with its saved scores unchanged and with links to its events

#### Scenario: Same links every time
- **WHEN** the report of an ended attempt is read twice
- **THEN** the links are identical both times
