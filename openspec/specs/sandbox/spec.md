# sandbox Specification

## Purpose

Runs a candidate's code and tests in an isolated, resource-limited environment so that untrusted or broken code cannot reach the network, the host's files, or other attempts.

## Requirements

### Requirement: One sandbox per attempt
The system SHALL run all code for an attempt inside a sandbox dedicated to that attempt, started when the attempt starts and identifiable by the attempt's ID.

#### Scenario: Sandbox starts with the attempt
- **WHEN** an attempt is started
- **THEN** a sandbox named for that attempt is running before the attempt is reported as ready

#### Scenario: Two attempts are separate
- **WHEN** two attempts exist at the same time
- **THEN** a file written in one attempt's sandbox is not visible in the other's

### Requirement: No network access
The sandbox SHALL have no network access other than loopback within itself.

#### Scenario: Outbound request fails
- **WHEN** a command in the sandbox requests an external URL
- **THEN** the request fails

#### Scenario: Loopback works
- **WHEN** a process in the sandbox listens on a local port and another process in the same sandbox connects to it
- **THEN** the connection succeeds

### Requirement: Only the attempt workspace is visible
The sandbox SHALL expose the attempt's workspace and its read-only dependencies, and MUST NOT expose any other host path, including the challenge's solution and bug definitions.

#### Scenario: Host home folders are absent
- **WHEN** a command in the sandbox lists the host's user folders
- **THEN** the path does not exist

#### Scenario: Workspace edits are visible immediately
- **WHEN** a file in the attempt workspace is saved through the file API
- **THEN** the next command in the sandbox sees the new content without any sync step

### Requirement: Resource limits
The sandbox SHALL enforce limits on CPU, memory and process count, and code that exceeds them MUST be stopped or refused without affecting the host or other attempts.

#### Scenario: Memory limit
- **WHEN** a process in the sandbox tries to allocate more memory than the limit
- **THEN** the process is killed and the server keeps responding

#### Scenario: Process limit
- **WHEN** a process in the sandbox spawns processes without bound
- **THEN** process creation fails at the limit and the server keeps responding

### Requirement: Unprivileged execution
Commands in the sandbox SHALL run as a non-root user with no added privileges.

#### Scenario: Not root
- **WHEN** a command in the sandbox reports its user ID
- **THEN** the ID is not 0

### Requirement: Offline dependencies
After one-time setup, running a challenge's tests in the sandbox SHALL NOT require network access, and the challenge's dependencies MUST be read-only to the candidate.

#### Scenario: Tests run offline
- **WHEN** setup has completed and tests are run in a sandbox with no network
- **THEN** the tests run to completion

### Requirement: Sandbox removal
The system SHALL remove an attempt's sandbox when the attempt ends, and SHALL remove sandboxes left over from a previous server run when the server starts.

#### Scenario: Ending an attempt
- **WHEN** an attempt is ended
- **THEN** its sandbox no longer exists and its workspace files remain on disk

#### Scenario: Orphans after a crash
- **WHEN** the server starts and sandboxes from an earlier run exist
- **THEN** those sandboxes are removed

### Requirement: Sandbox recovery
If an attempt that has not ended has no running sandbox, for example after the engine or the server restarted, the system SHALL start a new sandbox for it on its next use, with the workspace files unchanged.

#### Scenario: Engine restarted mid-attempt
- **WHEN** the sandbox engine is restarted during an attempt and the candidate then runs tests
- **THEN** a sandbox for the attempt is started again and the run uses the files as they were last saved

### Requirement: Availability is reported, never bypassed
The system SHALL report whether the sandbox engine is available and whether setup has been completed, and MUST NOT run candidate code outside a sandbox under any condition.

#### Scenario: Engine not running
- **WHEN** the sandbox engine is not running and an attempt is requested
- **THEN** the request is refused with a reason that says the engine must be started, and no code is run

#### Scenario: Setup not done
- **WHEN** the sandbox image or the challenge's dependencies are missing
- **THEN** the system reports that setup must be run, and names the command

### Requirement: Outdated image is reported
When the sandbox image was built by an earlier version than the application requires, the system SHALL report that setup must be run, and SHALL NOT start attempts or runs with it.

#### Scenario: Image from an earlier version
- **WHEN** the installed image is older than the application requires and an attempt is requested
- **THEN** the request is refused with a message that names the setup command

#### Scenario: After setup
- **WHEN** setup has been run
- **THEN** the image is reported as current
