# Spec Delta

## ADDED Requirements

### Requirement: Staged rounds are scored by stage
In a staged round, the areas for reproducing first, testing discipline, time management, prompt quality and checking the AI SHALL use the same thresholds as in a bug-fix round, counting a passed stage where a bug-fix round counts a fixed bug.

#### Scenario: Time marks
- **WHEN** a 45-minute round of five stages has two stages passed by minute 15 and four by minute 30
- **THEN** time management scores 4 and its evidence speaks of stages

#### Scenario: Stage left broken
- **WHEN** a test of an earlier stage fails in the last scored run
- **THEN** testing discipline is capped at 2 and the evidence says a regression was left

### Requirement: Task breakdown is not scored in a staged round
In a staged round, task breakdown SHALL be shown as not scored, with the reason that the round itself sets the order of work.

#### Scenario: Staged report
- **WHEN** the report of a staged round is read
- **THEN** task breakdown has no score, gives that reason, and does not affect the band

### Requirement: Code quality in a staged round
In a staged round, code quality SHALL compare the lines changed with the size of the reference change for the stages passed. A new file, or a test the candidate wrote, MUST NOT be treated as an unneeded change; changing an existing file that no unlocked stage needed SHALL lower the score by one.

#### Scenario: New module added
- **WHEN** the candidate passes three stages and puts part of the code in a new file
- **THEN** no point is taken off for that file, and its lines count as changed lines

#### Scenario: Unneeded file changed
- **WHEN** the candidate rewrites an existing file that no unlocked stage needed
- **THEN** one point is taken off and the evidence names the file

### Requirement: Band in a staged round
The readiness band of a staged round SHALL use the same rule as a bug-fix round, with the share of stages passed in place of the share of bugs fixed.

#### Scenario: Four of five
- **WHEN** four of five stages are passed and the scored areas average 3 or more
- **THEN** the band is on track, and the rule shown speaks of stages

#### Scenario: One of five
- **WHEN** one of five stages is passed
- **THEN** the band is needs work

### Requirement: The report lists stages
The report of a staged round SHALL list every stage as passed, not passed or not reached. For each unlocked stage it shows the task and the intended approach; for a stage not reached it shows the number only.

#### Scenario: Stopped at stage 3
- **WHEN** an attempt ends with stages 1 and 2 passed and stage 3 unlocked
- **THEN** stages 1 and 2 are passed, stage 3 is not passed and shows its intended approach, and stages 4 and 5 are not reached with no title, text or approach

### Requirement: Bug-fix scoring is unchanged
Adding staged rounds SHALL NOT change the areas, scores, band or suggestions of a bug-fix round, and a report saved earlier SHALL be shown as it was saved.

#### Scenario: Stored attempts
- **WHEN** the reports of earlier bug-fix attempts are generated again
- **THEN** they are identical except for the time of generation and the rules version
