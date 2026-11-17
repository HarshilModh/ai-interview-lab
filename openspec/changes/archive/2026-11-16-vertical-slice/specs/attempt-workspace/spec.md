# Spec Delta

## Purpose

Gives each practice attempt its own copy of a challenge's starting repository and lets the candidate browse and edit it safely, without ever touching files outside that copy.

## ADDED Requirements

### Requirement: Starting an attempt
The system SHALL start an attempt for a chosen challenge by creating a fresh workspace containing the challenge's starting repository and starting the attempt's sandbox, and SHALL return the attempt's ID, its task text and its status.

#### Scenario: Fresh workspace
- **WHEN** two attempts are started on the same challenge
- **THEN** each has its own workspace, and edits in one do not appear in the other

#### Scenario: Unknown challenge
- **WHEN** an attempt is requested for a challenge that does not exist
- **THEN** the request is rejected as not found and nothing is created

### Requirement: Attempt status
The system SHALL report an attempt's status, including whether its sandbox is running, its current score and whether it has ended.

#### Scenario: Status after reload
- **WHEN** the browser is reloaded during an attempt
- **THEN** the attempt's status, file tree and last score can be fetched again and the attempt continues

### Requirement: File tree
The system SHALL return the tree of files and folders in an attempt's workspace, excluding installed dependencies and tool output folders.

#### Scenario: Dependencies hidden
- **WHEN** the file tree is requested
- **THEN** the dependency folder is not listed

### Requirement: Reading and writing files
The system SHALL let the candidate read a file, save changes to a file and create a new file within the attempt's workspace.

#### Scenario: Save then read
- **WHEN** a file is saved with new content and then read
- **THEN** the new content is returned

#### Scenario: Create a file
- **WHEN** a file is created at a new path inside the workspace, including in a folder that does not exist yet
- **THEN** the file exists and appears in the tree

#### Scenario: Missing file
- **WHEN** a file that does not exist is read
- **THEN** the request is rejected as not found

### Requirement: Path guard
Every file operation MUST be confined to the attempt's workspace. A path that resolves outside it, including through `..` segments, an absolute path or a symbolic link, MUST be rejected without reading or writing anything.

#### Scenario: Traversal
- **WHEN** a read is requested for `../../etc/passwd`
- **THEN** the request is rejected and no file content is returned

#### Scenario: Absolute path
- **WHEN** a write is requested for an absolute path outside the workspace
- **THEN** the request is rejected and nothing is written

#### Scenario: Symbolic link pointing out
- **WHEN** a read is requested for a path inside the workspace that is a symbolic link to a file outside it
- **THEN** the request is rejected and no file content is returned

### Requirement: Ending an attempt
The system SHALL let the candidate end an attempt, after which its sandbox is removed, its workspace files are kept, and further edits and test runs are refused.

#### Scenario: Edits after ending
- **WHEN** a file save is requested for an ended attempt
- **THEN** the request is refused and the file is unchanged

### Requirement: Local access only
In the local phase the server SHALL accept connections from the local machine only.

#### Scenario: Not reachable from the network
- **WHEN** another machine on the same network tries to connect to the server's port
- **THEN** the connection is not accepted
