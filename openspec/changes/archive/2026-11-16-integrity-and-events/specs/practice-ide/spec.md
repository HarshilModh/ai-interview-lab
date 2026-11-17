# Spec Delta

## ADDED Requirements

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
