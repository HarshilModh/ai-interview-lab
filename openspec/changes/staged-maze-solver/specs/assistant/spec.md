# Spec Delta

## ADDED Requirements

### Requirement: Guidance in a staged round
In a staged round with a guiding assistant, the assistant SHALL be told that the candidate is building a feature stage by stage, and SHALL be instructed to explain, ask and hint without writing the stage's code. The instructions used in bug-fix rounds MUST NOT change.

#### Scenario: Asked to write the stage
- **WHEN** the candidate asks for the code of the current stage
- **THEN** the reply says it guides rather than writes the code, and gives a next step in words

#### Scenario: Recorded instructions
- **WHEN** a prompt is sent in a staged round
- **THEN** the log records a version of the instructions that differs from the bug-fix one

### Requirement: Locked stages are out of the assistant's reach
The assistant MUST NOT be able to read, search or list a locked stage, and nothing about one SHALL be sent to the provider.

#### Scenario: Asked what comes next
- **WHEN** the candidate asks what the next stage is and the assistant searches the workspace
- **THEN** no tool result and no part of the request contains anything from a locked stage

#### Scenario: Unlocked stage
- **WHEN** stage 2 has unlocked and the assistant has access to the whole repository
- **THEN** it can read stage 2's text and tests
