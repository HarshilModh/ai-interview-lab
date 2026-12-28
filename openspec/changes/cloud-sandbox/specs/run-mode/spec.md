## ADDED Requirements

### Requirement: Two whole modes
The system SHALL run in exactly one of two modes, local or hosted, fixed when it starts. The mode decides together where code runs, where rounds are stored and which ways to connect an AI model are offered. No setting SHALL combine parts of both. Without a chosen mode it runs locally, and an unknown mode stops the start with a message that names the two.

#### Scenario: Default
- **WHEN** the application is started with its normal command
- **THEN** it runs in local mode

#### Scenario: Mode mistyped
- **WHEN** the application is started with a mode that does not exist
- **THEN** it does not start, and the message names the two modes

### Requirement: Local mode is entirely local
In local mode, code SHALL run in the local sandbox engine and rounds SHALL be stored on the user's computer. The system MUST NOT contact the hosted version's services or load their libraries, even when their keys are configured. The only outside service it uses is the AI provider the user connected, if any.

#### Scenario: Cloud key present
- **WHEN** a key for the cloud sandbox service is configured and a round is played in local mode
- **THEN** the round runs in the local engine and the cloud service is not contacted

#### Scenario: Local engine stopped
- **WHEN** the local engine is not running in local mode
- **THEN** the page asks for it to be started, and does not offer the cloud

### Requirement: Hosted mode is entirely hosted
In hosted mode, code SHALL run only in cloud sandboxes, and no local sandbox engine is needed or used. Signing in to an AI provider through a program on the server's computer MUST NOT be offered.

#### Scenario: No local engine
- **WHEN** hosted mode runs on a computer without a local engine
- **THEN** a round can be started, tested in the terminal, scored and finished

#### Scenario: Assistant connections
- **WHEN** the assistant's settings are opened in hosted mode
- **THEN** only connections by API key are offered

#### Scenario: Same score
- **WHEN** the same files of a round are scored in both modes
- **THEN** both runs report the same result for every test

### Requirement: The modes do not share rounds
Rounds of one mode SHALL NOT be listed, opened, changed or cleaned up by the other.

#### Scenario: Switching modes
- **WHEN** hosted mode is started on a computer that has local rounds
- **THEN** those rounds are not listed, and they are unchanged when local mode is started again

### Requirement: Hosted mode stays private until it has accounts
Until sign-in exists, hosted mode SHALL accept connections only from the computer it runs on.

#### Scenario: Request from another computer
- **WHEN** another computer on the network opens the address of a server in hosted mode
- **THEN** it gets no connection
