# Spec Delta

## Purpose

Runs a challenge's test suite inside the attempt's sandbox, shows the candidate the output as it happens, and turns the results into a score that reflects how many seeded bugs have been fixed.

## ADDED Requirements

### Requirement: Running tests in the sandbox
The system SHALL run the challenge's test command inside the attempt's sandbox against the current workspace files, and MUST NOT run it anywhere else.

#### Scenario: Uses saved files
- **WHEN** a file is saved and tests are then run
- **THEN** the run reflects the saved content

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
The score MUST be derived only from a run the server itself started, with any earlier result output discarded before the run begins.

#### Scenario: Stale result file
- **WHEN** a result file from an earlier run, or one written by the candidate's code, exists before a run starts
- **THEN** it is removed and does not affect the new score
