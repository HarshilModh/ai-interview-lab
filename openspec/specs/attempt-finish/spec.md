# attempt-finish Specification

## Purpose

Brings an attempt to a clean close: a final scored run on frozen files, a short written explanation from the candidate, and a handover to the report.

## Requirements

### Requirement: Finishing freezes the attempt
When the candidate finishes an attempt, the system SHALL stop accepting file changes and test runs from the candidate, close its terminals, and remove its sandbox.

#### Scenario: Edits after Finish
- **WHEN** a file save or a test run is requested after Finish
- **THEN** the request is refused and the workspace is unchanged

#### Scenario: Terminals close
- **WHEN** the candidate finishes with a terminal open
- **THEN** the terminal closes and the attempt's sandbox no longer exists

### Requirement: Final scored run
Finishing SHALL run the tests one last time on the frozen workspace, using the same scoring rules as any other run, and the result of that run SHALL be the attempt's final score.

#### Scenario: Unscored changes are counted
- **WHEN** the candidate fixes a bug, does not run the tests, and finishes
- **THEN** the final score includes that fix

#### Scenario: Final run cannot be scored
- **WHEN** the final run errors or times out
- **THEN** the final score is the last valid score, and the report says the final run could not be scored

#### Scenario: Run in progress
- **WHEN** the candidate finishes while a test run is in progress
- **THEN** the request is refused with a reason and the attempt stays active

### Requirement: Explain step
After the final run, the system SHALL ask for a short explanation for each ticket whose bug is fixed, and SHALL store the answers with the attempt. The candidate MUST be able to skip the step.

#### Scenario: One prompt per fixed ticket
- **WHEN** two bugs are fixed at Finish
- **THEN** the explain step lists those two tickets and no others

#### Scenario: Nothing fixed
- **WHEN** no bug is fixed at Finish
- **THEN** the explain step is not shown and the report is produced

#### Scenario: Skipped
- **WHEN** the candidate skips the explain step
- **THEN** the attempt ends, the report is produced, and it says no explanations were given

#### Scenario: Answers are bounded
- **WHEN** an explanation longer than the limit is submitted
- **THEN** the request is rejected with a reason and nothing is stored

### Requirement: Finishing survives a reload
An attempt that has been finished but not yet explained SHALL remain in that state until the candidate submits or skips, including across page reloads and server restarts.

#### Scenario: Reload during the explain step
- **WHEN** the page is reloaded during the explain step
- **THEN** the explain step is shown again for the same tickets

### Requirement: Abandoning
The candidate SHALL be able to abandon an attempt without a final run or explain step. An abandoned attempt ends immediately and its report SHALL state that it was abandoned.

#### Scenario: Abandon
- **WHEN** the candidate abandons an attempt
- **THEN** the attempt ends with its last valid score and no explain step is shown

### Requirement: Finishing happens once
Finish, explanation and abandon requests SHALL be refused for an attempt that has already ended, and the stored report MUST NOT change.

#### Scenario: Second submission
- **WHEN** explanations are submitted for an attempt that has ended
- **THEN** the request is refused and the report is unchanged
