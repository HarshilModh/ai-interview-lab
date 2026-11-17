# Spec Delta

## ADDED Requirements

### Requirement: Baseline
Each attempt SHALL keep an unmodifiable copy of its starting repository, the baseline, for the life of the attempt.

#### Scenario: Baseline survives edits
- **WHEN** the candidate edits and deletes files in the workspace
- **THEN** the baseline still holds every file as it was when the attempt started

#### Scenario: Not writable by the candidate
- **WHEN** a command in the attempt's terminal or a file API request tries to change the baseline
- **THEN** nothing in the baseline changes

### Requirement: Session data is hidden
The attempt's record, event log, snapshots, transcript and run results MUST NOT be listed in the file tree, readable or writable through the file API, or present in the attempt's sandbox.

#### Scenario: Not in the tree
- **WHEN** the file tree is requested
- **THEN** only workspace files are listed

### Requirement: Stale saves are detected
When a file has changed on disk since the browser last read it, a save from the browser SHALL be refused unless the candidate confirms overwriting, and a file read SHALL return a version identifier the browser can send back.

#### Scenario: Changed in the terminal
- **WHEN** a file open in the editor is changed from the terminal and the candidate then saves their own edit
- **THEN** the save is refused with a reason saying the file changed on disk

#### Scenario: Confirmed overwrite
- **WHEN** the candidate confirms overwriting after such a refusal
- **THEN** the file is saved with the editor's content

### Requirement: Earlier attempts keep working
Attempts created before the baseline and session data existed SHALL be upgraded when first used, without losing workspace files or the last score.

#### Scenario: Old attempt opened
- **WHEN** an attempt created by the previous layout is opened
- **THEN** it has a baseline and session data, its workspace files and last score are unchanged, and tests can be run
