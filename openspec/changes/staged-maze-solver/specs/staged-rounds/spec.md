# Spec Delta

## Purpose

Lets a candidate practise a round where a feature is built in stages: each stage has its own task and tests, and the next one appears only when everything so far passes.

## ADDED Requirements

### Requirement: A staged round starts at stage 1
An attempt on a staged challenge SHALL start with the challenge's starting repository plus the task text and tests of stage 1 only. It SHALL state how many stages the round has.

#### Scenario: New staged attempt
- **WHEN** an attempt is started on the Maze Solver
- **THEN** stage 1's text is shown, its test file is in the workspace, and the attempt says there are five stages

#### Scenario: Staged template
- **WHEN** a staged challenge is installed and an assistant provider is usable
- **THEN** the "Staged build" template is available, and an attempt started with it has a 45-minute deadline

#### Scenario: Staged template on a bug-fix challenge
- **WHEN** an attempt is requested with the "Staged build" template on a bug-fix challenge
- **THEN** the request is rejected with a reason and nothing is created

### Requirement: Passing a stage unlocks the next
When a scored run requested by the candidate passes every test of the stages unlocked so far and breaks no other test, the system SHALL unlock the next stage: its task text and tests are added to the workspace, and later runs include them.

#### Scenario: Stage 1 passed
- **WHEN** the candidate fixes stage 1 and runs the tests
- **THEN** the score is 1 of 5, stage 2's text is shown and its test file is in the workspace

#### Scenario: Current stage passes but an earlier one broke
- **WHEN** a run passes stage 3's tests and fails one of stage 2's
- **THEN** stage 4 stays locked and the failing test is reported as a regression

#### Scenario: One stage at a time
- **WHEN** the candidate's code would already pass stage 3 when stage 2 is passed
- **THEN** that run unlocks stage 3 only, and the next run can unlock stage 4

#### Scenario: Last stage
- **WHEN** a run passes stage 5 and everything before it
- **THEN** the score is 5 of 5 and nothing further unlocks

#### Scenario: Run that cannot be scored
- **WHEN** a run is errored or stopped at the time limit
- **THEN** no stage unlocks

### Requirement: Only a run during the round unlocks a stage
The final run after Finish, and a run that ends after the deadline, SHALL count towards the score but MUST NOT unlock a stage.

#### Scenario: Stage passed by the final run
- **WHEN** the candidate finishes with unscored changes that pass the current stage
- **THEN** the stage counts as passed, and the next stage is neither added nor shown

### Requirement: An unlocked stage stays unlocked
Once unlocked, a stage SHALL remain so for the rest of the attempt, whatever later runs show, including after a reload or a server restart.

#### Scenario: Later regression
- **WHEN** stage 3 is unlocked and a later run fails stage 1
- **THEN** stage 3's text and tests are still there and the score drops by one

#### Scenario: Server restart
- **WHEN** the server restarts during an attempt with stage 3 unlocked
- **THEN** the attempt continues with stages 1 to 3 unlocked and the next run includes their tests

### Requirement: Locked stages are not exposed
During an attempt, a locked stage's title, text and tests MUST NOT appear in the workspace, in the sandbox, in any response to the browser, in the session log, or in anything the assistant can read. Only the number of stages is known.

#### Scenario: Looking for the next stage
- **WHEN** stage 2 is the current stage and the workspace, the attempt's status and the event stream of a test run are searched
- **THEN** nothing from stages 3 to 5 is found except that the round has five stages

#### Scenario: Answers stay hidden
- **WHEN** any response is requested for an active or finishing staged attempt
- **THEN** it contains no reference code and no explanation of how a stage is meant to be solved

### Requirement: Unlocking never writes outside the workspace
Adding a stage's files SHALL NOT follow links, and SHALL replace whatever the candidate has at those paths. A failure to add them to the workspace MUST NOT lose the unlock or the run's result.

#### Scenario: Test folder replaced by a link
- **WHEN** the candidate has replaced the test folder with a link to another location and passes the current stage
- **THEN** nothing is written at the link's target, the stage is unlocked, and the next run includes its tests

#### Scenario: File already at that path
- **WHEN** the candidate has created a file with the next stage's test file name
- **THEN** it is replaced by the stage's own test file when the stage unlocks

### Requirement: Explain step asks about passed stages
After the final run of a staged round, the explain step SHALL ask for one short explanation for each passed stage, with the same limits and the same choice to skip as in a bug-fix round.

#### Scenario: Two stages passed
- **WHEN** the attempt is finished with stages 1 and 2 passed
- **THEN** the explain step lists those two stages and no others

#### Scenario: No stage passed
- **WHEN** no stage is passed at Finish
- **THEN** the explain step is not shown and the report is produced

### Requirement: Replay shows when a stage unlocked
The replay of a staged round SHALL have a step for each unlock, and SHALL NOT show a stage's files at steps before it unlocked.

#### Scenario: Before the unlock
- **WHEN** stage 2 unlocked at step 40 and its test file is requested at step 39
- **THEN** the file is not found, and at step 40 it has its content and is not listed as the candidate's change
