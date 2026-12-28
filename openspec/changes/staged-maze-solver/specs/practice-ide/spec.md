# Spec Delta

## ADDED Requirements

### Requirement: Staged challenges in the picker
The picker SHALL show a staged challenge with its number of stages in place of bug counts, and SHALL allow Start only with a round that fits it.

#### Scenario: Round does not fit
- **WHEN** a bug-fix round is selected
- **THEN** the Maze Solver's Start button is disabled and says the round does not fit this challenge

#### Scenario: Practise without an assistant
- **WHEN** no provider is configured and free practice is selected
- **THEN** the Maze Solver can be started

### Requirement: Stages in the task panel
In a staged round, the task panel SHALL show the current stage's text first, keep earlier stages readable and marked as passed or failing, and show how many stages are still locked.

#### Scenario: Working on stage 3
- **WHEN** stage 3 is the current stage
- **THEN** its text is open, stages 1 and 2 can be opened again, and two stages are shown as locked with no title

### Requirement: A new stage is announced
When a stage unlocks, the interface SHALL say so, show its text and add its files to the file tree, without closing tabs or losing unsaved edits.

#### Scenario: Stage unlocked while a tab has unsaved edits
- **WHEN** a run unlocks stage 2 while another file has unsaved edits
- **THEN** a message says stage 2 is unlocked, screen readers are told, its text and test file appear, and the unsaved edits are still there

### Requirement: Staged wording
In a staged round, the live score, rubric, explain step and report SHALL speak of stages passed and MUST NOT mention bugs or tickets.

#### Scenario: Live score
- **WHEN** two stages are passed
- **THEN** the top bar shows 2 of 5 stages
