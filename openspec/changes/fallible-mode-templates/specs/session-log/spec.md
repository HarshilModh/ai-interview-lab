## MODIFIED Requirements

### Requirement: Prompt and reply events
The server SHALL append a prompt event for each prompt it accepts and a reply event when the reply ends. A prompt event records the text, the context mode, the open file and whether a selection or test output was attached. A reply event records the text, its code blocks, tool calls, token usage, model ID, why it ended (including that the candidate stopped it), its duration and, in a round with a fallible template, whether a flaw was requested for that prompt. The text and code blocks MUST NOT contain any planted-flaw trailer.

#### Scenario: One turn
- **WHEN** the candidate asks a question and the assistant reads one file before answering
- **THEN** the log holds a prompt event with the question followed by a reply event with the answer, one read tool call with its path, the token counts and the model ID

#### Scenario: Refused tool call is recorded
- **WHEN** a tool call is refused by the path guard
- **THEN** the reply event lists that call with its requested path and that it was refused, and holds no content of the requested file

#### Scenario: Planted reply
- **WHEN** a drawn prompt's reply ends with a trailer
- **THEN** the reply event holds the text without the trailer and says a flaw was requested

## ADDED Requirements

### Requirement: Planted-flaw events
The server SHALL append a planted-flaw event for each trailer it reads on a drawn prompt, before that prompt's reply event, holding the prompt's event number, the kind requested and reported, the file, the summary, the wrong lines, the correct lines, the index of the reply's code block that holds the wrong lines, whether the flaw is trackable and, if not, why. The attempt's start event SHALL name the template and MUST NOT hold the fallible rate, the cap, the seed or the drawn bugs.

#### Scenario: Planted flaw logged
- **WHEN** a drawn prompt's reply ends with a readable trailer
- **THEN** the log holds a planted-flaw event followed by the reply event for the same prompt

#### Scenario: Start event
- **WHEN** an attempt with the untrusted template starts
- **THEN** its start event names the template and holds no rate, cap or seed

#### Scenario: Log unreachable during the attempt
- **WHEN** the candidate asks for any data about an active attempt
- **THEN** no response contains a planted-flaw event or any part of one
