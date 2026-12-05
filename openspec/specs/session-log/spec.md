# session-log Specification

## Purpose
Keeps a trustworthy record of what happened during an attempt (events, file snapshots and the terminal transcript) so that later features can grade and replay the session.

## Requirements

### Requirement: Event log
The system SHALL append an event to the attempt's log for each of: attempt started, attempt ended, file opened, file saved, text pasted into the editor, test run finished, and terminal command entered. Each event MUST carry a sequence number unique within the attempt, a server timestamp and its type.

#### Scenario: Events in order
- **WHEN** a candidate opens a file, saves it and runs the tests
- **THEN** the log holds a file-open, a file-save and a test-run event, in that order, with increasing sequence numbers and timestamps

#### Scenario: Attempt boundaries
- **WHEN** an attempt is started and later ended
- **THEN** the first event is the attempt start and the last is the attempt end

### Requirement: Event contents
Events SHALL record what is needed to reconstruct the session: a save records the file path, size and snapshot hash; a paste records the file path and the size of the pasted text; a test run records its status, score, per-test results, any protected files that differed, and which workspace files differ from the baseline at that moment; a terminal command records the command text and its exit status.

#### Scenario: Test run event
- **WHEN** a scored run finishes with one target test passing
- **THEN** its event records the status as scored, the score as 1 of 6 and each test's name and outcome

#### Scenario: Edits made in the terminal are captured
- **WHEN** the candidate changes a file from the terminal and then runs the tests
- **THEN** the test-run event lists that file as differing from the baseline, with a snapshot of its content

#### Scenario: Paste event
- **WHEN** the candidate pastes 12 lines into an open file
- **THEN** an event records that file's path and the number of characters and lines pasted

### Requirement: Snapshots on save
The system SHALL store the content of every saved file, addressed by a hash of that content, and the save event SHALL reference it.

#### Scenario: Content can be recovered
- **WHEN** a file is saved three times with different content
- **THEN** each of the three contents can be read back using the hash in its save event

#### Scenario: Identical content stored once
- **WHEN** the same content is saved twice
- **THEN** both save events reference the same hash and one stored copy exists

### Requirement: Terminal transcript
The system SHALL record the raw output of the attempt's terminal sessions with timing, in addition to the command events.

#### Scenario: Output is kept
- **WHEN** the candidate runs a command that prints text in the terminal
- **THEN** the transcript contains that text

### Requirement: The candidate cannot read or alter the log
The event log, snapshots, transcript and attempt record MUST NOT be reachable from the attempt's sandbox or through the file API, and events reported by the browser MUST be limited to the file-open and paste types.

#### Scenario: Not in the sandbox
- **WHEN** a command in the attempt's terminal searches the whole filesystem for the event log
- **THEN** it is not found

#### Scenario: Not through the file API
- **WHEN** a file read is requested for a path that would resolve to the event log
- **THEN** the request is rejected

#### Scenario: Forged event type
- **WHEN** the browser reports an event of type test-run
- **THEN** the request is rejected and nothing is appended

### Requirement: Logging never blocks the candidate
A failure to write an event or snapshot SHALL NOT fail the candidate's action, and SHALL be reported on the server.

#### Scenario: Log cannot be written
- **WHEN** the event log cannot be written and the candidate saves a file
- **THEN** the save succeeds and the server reports the logging failure

### Requirement: Finish events
The system SHALL append an event when the candidate finishes, when explanations are submitted or skipped, when an attempt is abandoned, and when its report is produced.

#### Scenario: Finished attempt
- **WHEN** a candidate finishes and submits explanations
- **THEN** the log holds a finish event, the final test-run event, an explanation event and a report event, in that order, before the attempt-end event

#### Scenario: Explanation text is kept
- **WHEN** explanations are submitted
- **THEN** the explanation event holds each ticket's text

### Requirement: Prompt and reply events
The server SHALL append a prompt event for each prompt it accepts and a reply event when the reply ends. A prompt event records the text, the context mode, the open file and whether a selection or test output was attached. A reply event records the text, its code blocks, tool calls, token usage, model ID, why it ended (including that the candidate stopped it) and its duration.

#### Scenario: One turn
- **WHEN** the candidate asks a question and the assistant reads one file before answering
- **THEN** the log holds a prompt event with the question followed by a reply event with the answer, one read tool call with its path, the token counts and the model ID

#### Scenario: Refused tool call is recorded
- **WHEN** a tool call is refused by the path guard
- **THEN** the reply event lists that call with its requested path and that it was refused, and holds no content of the requested file

### Requirement: Steer events
The server SHALL append a steer event for each steering message once its outcome is known, before the reply event of that turn. A steer event records the text, whether it was delivered, the step that received it or why it was not delivered, and how much reply text came before it.

#### Scenario: Steered turn
- **WHEN** the candidate steers once during a reply and the message is delivered
- **THEN** the log holds the prompt event, then the steer event with the step that received it and the length of the reply text at that point, then the reply event

#### Scenario: Steer not delivered
- **WHEN** a steering message arrives as the turn ends
- **THEN** its steer event records that it was not delivered and why

### Requirement: Reply code blocks are numbered
Each code block in a reply SHALL be recorded in the reply event with an index, its language label if any, and its text, so that later events can refer to it.

#### Scenario: Two blocks
- **WHEN** a reply contains two fenced code blocks
- **THEN** its reply event lists both blocks with indexes 0 and 1

### Requirement: Pastes are matched to replies
When the browser reports a paste with its text, the server SHALL compare the text with the code blocks of the attempt's earlier replies, ignoring differences in indentation and blank lines, and the paste event SHALL record the best match: the reply's event number, the block index and whether the paste equals the block or is part of it, or that nothing matched.

#### Scenario: Pasted block from a reply
- **WHEN** the candidate copies a code block from a reply and pastes it into a file with different indentation
- **THEN** the paste event records that reply's event number, the block index and an exact match

#### Scenario: Part of a block
- **WHEN** the candidate pastes four lines taken from a longer code block
- **THEN** the paste event records that block and a partial match

#### Scenario: Unrelated paste
- **WHEN** the candidate pastes text that appears in no reply
- **THEN** the paste event records no match

### Requirement: Pasted text is not kept
Pasted text sent by the browser SHALL be used only for matching. The paste event MUST NOT store the text itself, and the server SHALL accept at most a fixed size of pasted text for matching, still logging the paste's size when the text is larger.

#### Scenario: Paste event contents
- **WHEN** a paste is reported with its text
- **THEN** the paste event holds the path, sizes and match result but not the pasted text

#### Scenario: Very large paste
- **WHEN** the candidate pastes more text than the matching limit
- **THEN** the paste event records its size and that it was too large to match
