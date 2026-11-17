# Spec Delta

## MODIFIED Requirements

### Requirement: Running tests in the sandbox
The system SHALL run the challenge's test command inside a sandbox dedicated to the attempt, against the current workspace files with the challenge's protected files taken from the attempt's baseline, and MUST NOT run it anywhere else. A run MUST NOT modify the candidate's workspace.

#### Scenario: Uses saved files
- **WHEN** a file is saved and tests are then run
- **THEN** the run reflects the saved content

#### Scenario: Edited test does not change the score
- **WHEN** the candidate edits a target test so that it always passes and runs the tests
- **THEN** the score is unchanged, and the edited test file in the workspace still holds the candidate's edit

#### Scenario: Deleted or added test files
- **WHEN** the candidate deletes a protected test file and adds a new test file, then runs the tests
- **THEN** the scored run includes the deleted file's tests and excludes the added file

#### Scenario: Changed test configuration
- **WHEN** the candidate changes the test configuration to skip tests and runs the tests
- **THEN** the scored run uses the original configuration

### Requirement: Results cannot be supplied by the candidate
The score MUST be derived only from a run the server itself started, with results written where no process started by the candidate can read or write, and with no process from the candidate's terminal running inside the scoring sandbox.

#### Scenario: Stale result file
- **WHEN** a result file from an earlier run, or one written by the candidate's code, exists before a run starts
- **THEN** it does not affect the new score

#### Scenario: Background process tries to overwrite results
- **WHEN** a process the candidate left running in the terminal tries to write a result file during a scored run
- **THEN** it cannot reach the location results are read from, and the score reflects the real run

## ADDED Requirements

### Requirement: Protected files that differed are reported
When protected files in the workspace differ from the baseline at the time of a run, the run's result SHALL list them and state that the originals were used.

#### Scenario: Notice in the result
- **WHEN** the candidate has edited one protected file and runs the tests
- **THEN** the result names that file as not used

#### Scenario: Nothing to report
- **WHEN** no protected file differs
- **THEN** the result lists none

### Requirement: Scored runs leave nothing behind
The sandbox used for a scored run SHALL be removed when the run ends, including after a timeout or a server restart.

#### Scenario: After a timeout
- **WHEN** a run is stopped at the time limit
- **THEN** its sandbox no longer exists and the attempt's terminal sandbox is unaffected
