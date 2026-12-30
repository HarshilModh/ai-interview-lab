## ADDED Requirements

### Requirement: Terminals survive an interruption of a cloud sandbox
When a cloud sandbox pauses, or the connection to it drops, its open terminals SHALL continue with the same shell once it is back. While a terminal waits, the page SHALL say so, and input typed meanwhile MUST either reach the shell once and in order or be refused visibly.

#### Scenario: Dropped connection
- **WHEN** the connection between the server and the sandbox drops while a command is running, and comes back
- **THEN** the terminal shows the output that follows and the command's end is recorded once

#### Scenario: Pause while a service runs
- **WHEN** the sandbox is paused and continued while the challenge's service runs in one terminal
- **THEN** the service answers a request made from a second terminal

#### Scenario: Sandbox lost
- **WHEN** the sandbox no longer exists
- **THEN** the terminal says so and offers a new one, which starts in the workspace with the files as last brought in step
