# Spec Delta

## ADDED Requirements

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
