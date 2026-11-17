# test-runner Specification

## Purpose

Runs a challenge's test suite inside the attempt's sandbox, shows the candidate the output as it happens, and turns the results into a score that reflects how many seeded bugs have been fixed.

## Requirements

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

### Requirement: Streamed output
The system SHALL stream the test command's output to the browser while it runs, and SHALL signal when the run has finished.

#### Scenario: Output arrives during the run
- **WHEN** a test run is in progress
- **THEN** output lines are delivered before the run finishes

### Requirement: Per-test results
After a run the system SHALL report each test's name and whether it passed or failed, with the failure message for failed tests.

#### Scenario: Results list
- **WHEN** a run finishes on a new attempt of the movie watchlist challenge
- **THEN** the results list every test, with six marked failed and the rest passed

### Requirement: Score
The system SHALL compute the score as the number of target tests that now pass out of the number of target tests, where target tests are those broken by the attempt's bugs, and SHALL report separately as regressions any non-target test that fails.

#### Scenario: New attempt
- **WHEN** tests are run on a new attempt with six bugs
- **THEN** the score is 0 of 6 with no regressions

#### Scenario: One bug fixed
- **WHEN** the candidate fixes one bug correctly and runs tests
- **THEN** the score is 1 of 6

#### Scenario: A regression
- **WHEN** an edit breaks a test that passed at the start
- **THEN** that test is reported as a regression and is not counted in the score

### Requirement: Runs that cannot be scored
If the test command produces no usable results, for example because the code does not compile, the system SHALL report the run as errored, show the output, and leave the previous score unchanged.

#### Scenario: Syntax error
- **WHEN** a source file has a syntax error and tests are run
- **THEN** the run is reported as errored with the compiler output, and the score shown is the last valid one

### Requirement: Time limit
A test run SHALL be stopped if it exceeds the time limit, and the candidate SHALL be told that it timed out.

#### Scenario: Infinite loop
- **WHEN** the code under test never returns
- **THEN** the run is stopped at the time limit, reported as timed out, and the sandbox remains usable for the next run

### Requirement: One run at a time
The system SHALL allow at most one test run per attempt at a time.

#### Scenario: Second run requested
- **WHEN** a test run is requested while one is already in progress for the same attempt
- **THEN** the second request is refused with a reason

### Requirement: Results cannot be supplied by the candidate
The score MUST be derived only from a run the server itself started, with results written where no process started by the candidate can read or write, and with no process from the candidate's terminal running inside the scoring sandbox.

#### Scenario: Stale result file
- **WHEN** a result file from an earlier run, or one written by the candidate's code, exists before a run starts
- **THEN** it does not affect the new score

#### Scenario: Background process tries to overwrite results
- **WHEN** a process the candidate left running in the terminal tries to write a result file during a scored run
- **THEN** it cannot reach the location results are read from, and the score reflects the real run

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
