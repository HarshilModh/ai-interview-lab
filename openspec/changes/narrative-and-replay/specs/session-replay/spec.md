# Spec Delta

## Purpose

Lets a candidate step back through an ended attempt and see the files, chat, test results and terminal commands as they were at any logged moment, so feedback can be checked against what actually happened.

## ADDED Requirements

### Requirement: Replay only after the end
The replay of an attempt SHALL be available only once the attempt has ended. Requests for the timeline or for file state at a step MUST be refused for an attempt that is active or finishing, and nothing from the log, snapshots or hidden data may be returned.

#### Scenario: Running attempt
- **WHEN** the replay timeline is requested for an active attempt
- **THEN** the request is refused and no events are returned

#### Scenario: Waiting for explanations
- **WHEN** file state at a step is requested for an attempt in the explain step
- **THEN** the request is refused and no file content is returned

### Requirement: Timeline of steps
The replay SHALL describe the session as an ordered list of steps, one per logged event, each with the event's sequence number, the minute from the start, its kind and a short label written for the candidate.

#### Scenario: Steps follow the log
- **WHEN** the timeline of an ended attempt is read
- **THEN** it has one step per logged event, in sequence order, and each step's number is that event's sequence number

#### Scenario: Labels describe the event
- **WHEN** a step is a test run that passed 3 of 6 target tests
- **THEN** its label says it was a test run and shows 3 of 6

### Requirement: Hidden settings stay hidden
The timeline MUST NOT contain a fallible round's rate or cap, credentials, or the hidden trailer of a planted flaw. A planted flaw MAY be shown, as the report shows it, because the attempt has ended.

#### Scenario: Fallible round
- **WHEN** the timeline of an ended fallible round is read
- **THEN** each planted flaw appears as a step with its kind and summary, and no step contains the round's rate, its cap or a key

### Requirement: Files at a step
The replay SHALL give, for any step, the files that differ from the starting repository and the content of any one file as it was after that step. Content comes from the starting repository, the snapshots of saves up to that step and the changed-file snapshots recorded by test runs up to that step.

#### Scenario: Saved edit
- **WHEN** a file was saved at step 12 and again at step 30
- **THEN** the file at step 20 has the content saved at step 12, and at step 30 the content saved at step 30

#### Scenario: Before any change
- **WHEN** file state is requested at the first step
- **THEN** no file is listed as changed and each file has its starting content

#### Scenario: Edit made in the terminal
- **WHEN** a file was changed from the terminal and a test run followed at step 40
- **THEN** the file shows the changed content from step 40 on

#### Scenario: Deleted file
- **WHEN** a test run at step 50 recorded a file as deleted
- **THEN** from step 50 on that file is listed as deleted and has no content

#### Scenario: Path outside the workspace
- **WHEN** file content at a step is requested for `../../etc/passwd` or a path into the attempt's hidden data
- **THEN** the request is rejected

### Requirement: Chat, tests and terminal at a step
The replay SHALL show, for any step, the prompts, steers and replies sent up to that step, the most recent test results up to that step, and the terminal commands run up to that step.

#### Scenario: Reply not yet sent
- **WHEN** the replay is at a step between a prompt and its reply
- **THEN** the chat shows the prompt and not the reply

#### Scenario: Latest results
- **WHEN** the replay is at a step after the second of three test runs
- **THEN** the test results shown are those of the second run

### Requirement: Replay screen
The app SHALL have a replay screen for an ended attempt, opened from its report, with a scrubber marked by event kind, controls and keys to step to the previous and next event, and read-only views of the files, chat, test results and terminal commands at the current step.

#### Scenario: Stepping
- **WHEN** the candidate presses the next-step key on the replay screen
- **THEN** the replay moves to the next event and every view updates to that step

#### Scenario: Nothing can be edited
- **WHEN** the candidate types in the replay's file view
- **THEN** the content does not change and nothing is saved

#### Scenario: Both themes
- **WHEN** the replay screen is shown in the light and in the dark theme
- **THEN** every marker, label and view is readable in both

### Requirement: Replay opens at an event
The replay screen SHALL be addressable by attempt and step, so a link or a reload opens the same moment. A step that is not in the log SHALL open the replay at the nearest earlier step and say so.

#### Scenario: Reload
- **WHEN** the candidate reloads the replay screen at step 42
- **THEN** the replay opens at step 42

#### Scenario: Unknown step
- **WHEN** the replay is opened at a step number larger than any in the log
- **THEN** it opens at the last step and says the requested step was not found
