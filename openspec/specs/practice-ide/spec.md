# practice-ide Specification

## Purpose

The browser interface a candidate uses during a practice attempt: choosing a challenge, reading the task, editing code, running tests and seeing the score.

## Requirements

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
The interface SHALL let the candidate finish the attempt after a confirmation that offers Finish and Abandon, and SHALL then show the explain step when there is something to explain, followed by the report, with editing and Run Tests disabled.

#### Scenario: End attempt
- **WHEN** the candidate confirms Finish
- **THEN** the final run's progress is shown, files become read-only, and the explain step or the report follows

#### Scenario: Abandon
- **WHEN** the candidate chooses Abandon and confirms
- **THEN** the report is shown, marked as abandoned

### Requirement: Resuming after a reload
The interface SHALL return to the current attempt after a page reload.

#### Scenario: Reload mid-attempt
- **WHEN** the page is reloaded during an attempt
- **THEN** the same attempt's files, task and last score are shown

### Requirement: Terminal tab
The interface SHALL provide a Terminal tab beside the Tests tab in the bottom panel, with the ability to open a second terminal, and SHALL keep a terminal's session and scrollback when the candidate switches tabs.

#### Scenario: Switching tabs
- **WHEN** the candidate starts a command in the terminal, switches to Tests and back
- **THEN** the command is still running and earlier output is still shown

#### Scenario: Second terminal
- **WHEN** the candidate opens a second terminal
- **THEN** both shells are usable independently

#### Scenario: Ended attempt
- **WHEN** the attempt has ended
- **THEN** the Terminal tab shows that the terminal is closed and accepts no input

### Requirement: Notice when protected files were not used
When a run reports protected files that differed, the interface SHALL show, with the results, which files were not used and that the workspace copies were left as they are.

#### Scenario: Edited test
- **WHEN** the candidate edits a test file and presses Run Tests
- **THEN** a notice names the file, says the original was used for scoring, and points to the terminal for running the edited version

### Requirement: Files changed outside the editor
The interface SHALL refresh the file tree after terminal commands and on request, reload an open file that changed on disk when it has no unsaved edits, and ask before overwriting when it does.

#### Scenario: File created in the terminal
- **WHEN** the candidate creates a file from the terminal
- **THEN** it appears in the file tree without a page reload

#### Scenario: Clean tab reloads
- **WHEN** an open file with no unsaved edits is changed from the terminal
- **THEN** the editor shows the new content

#### Scenario: Unsaved tab conflicts
- **WHEN** an open file with unsaved edits is changed from the terminal and the candidate saves
- **THEN** the interface asks whether to overwrite the file on disk or reload it, and does neither until the candidate chooses

### Requirement: Session activity is reported
The interface SHALL report file opens and pastes into the editor to the server for the event log, without interrupting editing if reporting fails.

#### Scenario: Paste is reported
- **WHEN** the candidate pastes text into the editor
- **THEN** a paste event for that file reaches the log

#### Scenario: Reporting fails
- **WHEN** the server cannot be reached while the candidate is typing
- **THEN** editing continues without an error dialog

### Requirement: Theme toggle in the top bar
The top bar SHALL contain a control that switches between light and dark, labelled for assistive technology with the theme it switches to.

#### Scenario: Toggle during an attempt
- **WHEN** the candidate switches theme while editing a file with unsaved changes and a terminal running a command
- **THEN** the theme changes, the unsaved changes and the editor's undo history are kept, and the terminal's session and scrollback are kept

### Requirement: Editor and terminal follow the theme
The code editor and the terminal SHALL use colour themes derived from the product's palette for both light and dark, including syntax colours, selection, cursor and the terminal's sixteen colours.

#### Scenario: Readable in both themes
- **WHEN** a TypeScript file is open and a coloured command output is in the terminal
- **THEN** code and output are readable in both themes, with the syntax and terminal colours meeting the contrast floor against their backgrounds

### Requirement: Explain step
The interface SHALL show each fixed ticket with a text box for the candidate's explanation, a count of characters remaining, and controls to submit or skip.

#### Scenario: Submit
- **WHEN** the candidate fills in the explanations and submits
- **THEN** the report is shown with those explanations

#### Scenario: Files can be consulted
- **WHEN** the candidate is in the explain step
- **THEN** the workspace files can still be opened read-only

### Requirement: Report view
The interface SHALL show the report of an ended attempt: final score, readiness band, each area with its score, rule and evidence, each ticket as fixed or missed with its fix, and the suggestions.

#### Scenario: Evidence is visible
- **WHEN** the candidate looks at an area in the report
- **THEN** the rule that applied and the measured values are shown

#### Scenario: Reopening later
- **WHEN** the candidate opens an ended attempt again
- **THEN** the same report is shown

#### Scenario: Back to challenges
- **WHEN** the candidate is done reading
- **THEN** they can return to the challenge picker or browse the attempt's files
