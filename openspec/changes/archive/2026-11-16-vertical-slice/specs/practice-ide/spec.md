# Spec Delta

## Purpose

The browser interface a candidate uses during a practice attempt: choosing a challenge, reading the task, editing code, running tests and seeing the score.

## ADDED Requirements

### Requirement: Choosing a challenge
The interface SHALL show the available challenges and let the candidate start an attempt on one.

#### Scenario: Start from the picker
- **WHEN** the candidate picks the movie watchlist challenge and starts
- **THEN** the editor view opens for a new attempt with the task visible

### Requirement: Task and tickets
The interface SHALL show the challenge's task text and its tickets throughout the attempt, in a panel the candidate can collapse.

#### Scenario: Tickets stay available
- **WHEN** the candidate is editing a file
- **THEN** the tickets can still be read without leaving the editor

### Requirement: File tree and editor tabs
The interface SHALL show the workspace's file tree, open files in editor tabs with syntax highlighting, and let the candidate create a new file.

#### Scenario: Open two files
- **WHEN** the candidate opens two files from the tree
- **THEN** both are open in tabs and switching tabs keeps each file's unsaved edits

### Requirement: Saving
The interface SHALL save the active file with Ctrl+S or Cmd+S, and SHALL mark tabs that have unsaved changes.

#### Scenario: Unsaved marker
- **WHEN** the candidate edits a file
- **THEN** its tab shows an unsaved marker until it is saved

#### Scenario: Save fails
- **WHEN** a save is refused or the server cannot be reached
- **THEN** the tab stays marked unsaved and an error is shown

### Requirement: Running tests
The interface SHALL provide a Run Tests control that saves any unsaved files, starts a run, shows the streamed output and then the per-test results, and is disabled while a run is in progress.

#### Scenario: Run with unsaved edits
- **WHEN** the candidate presses Run Tests with unsaved edits
- **THEN** the edits are saved first and the run reflects them

#### Scenario: Results shown
- **WHEN** a run finishes
- **THEN** each test is listed as passed or failed, and a failed test's message can be read

### Requirement: Live score
The interface SHALL show the current score in the top bar, update it after every scored run, and show regressions when there are any.

#### Scenario: Score updates
- **WHEN** a run finishes with one more target test passing than before
- **THEN** the top bar's score increases by one without a page reload

### Requirement: Sandbox status
The interface SHALL show whether the attempt's sandbox is running. When the sandbox engine is unavailable or setup is incomplete, it SHALL show a blocking message that says what to do, and SHALL NOT offer to run anything.

#### Scenario: Engine stopped
- **WHEN** the sandbox engine is not running
- **THEN** a blocking message tells the candidate to start it, and starting an attempt and running tests are unavailable

### Requirement: Ending an attempt
The interface SHALL let the candidate end the attempt after a confirmation, and SHALL then show the final score with editing and Run Tests disabled.

#### Scenario: End attempt
- **WHEN** the candidate confirms End attempt
- **THEN** the final score is shown, files become read-only, and the candidate can return to the challenge picker

### Requirement: Resuming after a reload
The interface SHALL return to the current attempt after a page reload.

#### Scenario: Reload mid-attempt
- **WHEN** the page is reloaded during an attempt
- **THEN** the same attempt's files, task and last score are shown
