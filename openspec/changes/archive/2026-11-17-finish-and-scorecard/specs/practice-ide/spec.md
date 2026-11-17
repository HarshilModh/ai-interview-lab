# Spec Delta

## MODIFIED Requirements

### Requirement: Ending an attempt
The interface SHALL let the candidate finish the attempt after a confirmation that offers Finish and Abandon, and SHALL then show the explain step when there is something to explain, followed by the report, with editing and Run Tests disabled.

#### Scenario: End attempt
- **WHEN** the candidate confirms Finish
- **THEN** the final run's progress is shown, files become read-only, and the explain step or the report follows

#### Scenario: Abandon
- **WHEN** the candidate chooses Abandon and confirms
- **THEN** the report is shown, marked as abandoned

## ADDED Requirements

### Requirement: Explain step
The interface SHALL show each fixed ticket with a text box for the candidate's explanation, a count of characters remaining, and controls to submit or skip.

#### Scenario: Submit
- **WHEN** the candidate fills in the explanations and submits
- **THEN** the report is shown with those explanations

#### Scenario: Files can be consulted
- **WHEN** the candidate is in the explain step
- **THEN** the workspace files can still be opened read-only

### Requirement: Report view
The interface SHALL show the report of an ended attempt: final score, readiness band, each area with its score, rule and evidence, each ticket as fixed or missed with its fix, and the suggestions.

#### Scenario: Evidence is visible
- **WHEN** the candidate looks at an area in the report
- **THEN** the rule that applied and the measured values are shown

#### Scenario: Reopening later
- **WHEN** the candidate opens an ended attempt again
- **THEN** the same report is shown

#### Scenario: Back to challenges
- **WHEN** the candidate is done reading
- **THEN** they can return to the challenge picker or browse the attempt's files
