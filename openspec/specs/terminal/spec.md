# terminal Specification

## Purpose
Gives the candidate an interactive shell inside the attempt's sandbox, so they can run single tests, start the service, and inspect the repository the way they would in a real round.

## Requirements

### Requirement: Interactive shell in the sandbox
The system SHALL provide an interactive shell that runs inside the attempt's sandbox, starts in the workspace folder, and is subject to the same isolation and limits as everything else in that sandbox.

#### Scenario: Runs in the workspace
- **WHEN** the candidate opens the terminal and prints the working directory
- **THEN** it is the workspace folder and the repository's files are listed

#### Scenario: Same isolation
- **WHEN** the candidate requests an external URL from the terminal
- **THEN** the request fails, and the user ID reported is not 0

#### Scenario: Useful for the task
- **WHEN** the candidate runs a single test file from the terminal
- **THEN** the test runner runs offline and prints that file's results

### Requirement: Full terminal behaviour
The terminal SHALL support interactive programs: input is sent as typed, output is streamed, colours and cursor movement are rendered, the size follows the panel, and Ctrl+C interrupts the running command.

#### Scenario: Interrupt
- **WHEN** a long-running command is running and the candidate presses Ctrl+C
- **THEN** the command stops and the prompt returns

#### Scenario: Resize
- **WHEN** the terminal panel is resized
- **THEN** programs in the shell see the new number of columns and rows

### Requirement: Service can be run and called locally
The candidate SHALL be able to start the challenge's service in the terminal and call it from a second terminal in the same attempt.

#### Scenario: Reproduce a ticket
- **WHEN** the candidate starts the service in one terminal and requests one of its endpoints from another
- **THEN** the response from the service is printed

### Requirement: Commands are recorded
Each command the candidate enters at the shell prompt SHALL be recorded as a terminal-command event, and markers used for recording MUST NOT be visible in the terminal.

#### Scenario: Command event
- **WHEN** the candidate runs `grep -rn toOffset src`
- **THEN** a terminal-command event with that text is logged and the terminal shows only the command and its output

### Requirement: Terminal lifecycle
A terminal SHALL be available only for an attempt that has not ended. It MUST close when the attempt ends, and after a sandbox restart the candidate SHALL be able to open a new shell with the workspace files intact.

#### Scenario: Ended attempt
- **WHEN** a terminal is requested for an ended attempt
- **THEN** the request is refused

#### Scenario: Attempt ends while open
- **WHEN** the attempt is ended while a terminal is open
- **THEN** the terminal closes and says the attempt has ended

#### Scenario: After a restart
- **WHEN** the sandbox is restarted and the candidate reopens the terminal
- **THEN** a new shell starts in the workspace with the saved files

### Requirement: Local connections only
Terminal connections MUST be accepted only from the application's own page on the local machine.

#### Scenario: Another site
- **WHEN** a page from another origin tries to open a terminal connection
- **THEN** the connection is refused

### Requirement: Bounded use
The system SHALL limit the number of terminals open at once for an attempt.

#### Scenario: Too many terminals
- **WHEN** more terminals are requested than the limit allows
- **THEN** the extra request is refused with a reason
