# Spec Delta

## MODIFIED Requirements

### Requirement: Terminal transcript
In local mode the system SHALL record the raw output of the attempt's terminal sessions with timing, in addition to the command events. In hosted mode the raw output MUST NOT be stored; the command events are recorded as in local mode.

#### Scenario: Output is kept
- **WHEN** the candidate runs a command that prints text in the terminal in local mode
- **THEN** the transcript contains that text

#### Scenario: Hosted round
- **WHEN** the candidate runs a command that prints text in the terminal in hosted mode
- **THEN** the log holds the command and its result, and the printed text is stored nowhere
