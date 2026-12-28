# Spec Delta

## MODIFIED Requirements

### Requirement: Score
In a bug-fix round, the system SHALL compute the score as the number of target tests that now pass out of the number of target tests, where target tests are those broken by the attempt's bugs, and SHALL report separately as regressions any non-target test that fails.

#### Scenario: New attempt
- **WHEN** tests are run on a new attempt with six bugs
- **THEN** the score is 0 of 6 with no regressions

#### Scenario: One bug fixed
- **WHEN** the candidate fixes one bug correctly and runs tests
- **THEN** the score is 1 of 6

#### Scenario: A regression
- **WHEN** an edit breaks a test that passed at the start
- **THEN** that test is reported as a regression and is not counted in the score

## ADDED Requirements

### Requirement: Score in a staged round
In a staged round, the system SHALL compute the score as the number of unlocked stages whose tests all pass out of the number of stages in the challenge, and SHALL report as regressions the failing tests that do not belong to the current stage.

#### Scenario: New staged attempt
- **WHEN** tests are run on a new Maze Solver attempt
- **THEN** the score is 0 of 5 with no regressions

#### Scenario: Stage partly done
- **WHEN** some of the current stage's tests pass and others fail
- **THEN** the stage does not count, and each test's result is shown

#### Scenario: Earlier stage broken
- **WHEN** stages 1 and 2 were passed and an edit for stage 3 breaks one test of stage 1
- **THEN** the score is 1 of 5 and that test is reported as a regression

### Requirement: One slow test does not hide the others
In a staged challenge, a test whose code does not finish within a few seconds SHALL be reported as failed while the rest of the suite still runs and is scored.

#### Scenario: Endless search
- **WHEN** the candidate's solver never ends on one maze
- **THEN** that test fails and says it ran out of time, the other tests have results, and the run is scored
