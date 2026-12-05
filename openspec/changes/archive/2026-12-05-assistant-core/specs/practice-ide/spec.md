# Spec Delta

## MODIFIED Requirements

### Requirement: Choosing a challenge
The interface SHALL show the available challenges and let the candidate start an attempt on one. Before starting, it SHALL let the candidate choose whether the round has an assistant and, if so, its context mode (full repo or current file), the starting model tier (strong or weak, with each model's name) and the message budget (10, 20, 40, the configured default, or no limit). When no provider is usable, the assistant choice SHALL be disabled with the reason and a link to the assistant settings.

#### Scenario: Start from the picker
- **WHEN** the candidate picks the movie watchlist challenge and starts
- **THEN** the editor view opens for a new attempt with the task visible

#### Scenario: Start with the assistant
- **WHEN** the candidate turns the assistant on, picks full repo and starts
- **THEN** the editor view opens with the chat panel available and the messages-left counter showing the full budget

#### Scenario: No provider configured
- **WHEN** no provider is usable
- **THEN** the assistant choice is off and disabled, and the picker says how to set up a key

### Requirement: Session activity is reported
The interface SHALL report file opens and pastes into the editor to the server for the event log, without interrupting editing if reporting fails. A paste report SHALL include the pasted text, up to the server's matching limit, so the server can match it against replies.

#### Scenario: Paste is reported
- **WHEN** the candidate pastes text into the editor
- **THEN** a paste event for that file reaches the log

#### Scenario: Reporting fails
- **WHEN** the server cannot be reached while the candidate is typing
- **THEN** editing continues without an error dialog

#### Scenario: Paste from the chat
- **WHEN** the candidate copies a code block from the chat and pastes it into a file
- **THEN** the paste event in the log records a match with that reply's block

## ADDED Requirements

### Requirement: Chat panel
In an attempt with an assistant, the interface SHALL show a collapsible chat panel on the right with the conversation, a message input and a send control. Replies SHALL appear as they stream, with code blocks highlighted and tool activity shown inline.

#### Scenario: Ask a question
- **WHEN** the candidate types a question and sends it
- **THEN** the question appears in the conversation and the reply appears progressively below it

#### Scenario: No assistant in this round
- **WHEN** an attempt was started without an assistant
- **THEN** no chat panel or messages-left counter is shown

### Requirement: Steer, queue and stop while a reply streams
While a reply streams, the chat input SHALL stay enabled and sending SHALL steer the running reply. The conversation SHALL show a steering message where it was added, or that it was not delivered; a message that was not delivered SHALL become the queued prompt. The candidate SHALL be able to queue one prompt to be sent when the reply ends, and edit or cancel it before then. A Stop control SHALL end the reply.

#### Scenario: Steer
- **WHEN** the candidate sends a message while a reply streams
- **THEN** the message appears in the conversation at the point it was added and the reply continues after it

#### Scenario: Queue
- **WHEN** the candidate queues a prompt while a reply streams
- **THEN** the prompt is shown as queued, can be edited or cancelled, and is sent as a new prompt when the reply ends

#### Scenario: Stop
- **WHEN** the candidate presses Stop
- **THEN** the reply stops, the partial reply stays in the conversation and the input is ready for the next prompt

### Requirement: Copy without Apply
Each code block in a reply SHALL have a Copy control that puts the block's text on the clipboard. The interface MUST NOT offer any control that applies assistant code to a file.

#### Scenario: Copy a block
- **WHEN** the candidate presses Copy on a code block
- **THEN** the block's text is on the clipboard and no file has changed

### Requirement: What is sent with a prompt
In current-file mode the chat SHALL show which file and selection will be sent with the next prompt. In both modes it SHALL offer a control to attach the latest test output to the next prompt.

#### Scenario: Current-file mode indicator
- **WHEN** the candidate has `src/routes/lists.ts` open with ten lines selected in current-file mode
- **THEN** the chat input shows that file and the selection will be sent

### Requirement: Messages left
The top bar SHALL show the messages left in an attempt with an assistant. At zero, or when the token cap is reached or the attempt is no longer active, the chat input SHALL be disabled with the reason.

#### Scenario: Last message
- **WHEN** the candidate sends the last message in the budget and the reply ends
- **THEN** the counter shows zero and the input is disabled with a note that the budget is used up

### Requirement: Chat errors are shown in place
When a turn fails or is refused, the chat SHALL show the reason in the conversation and keep the candidate's unsent text, without blocking the rest of the interface.

#### Scenario: Provider error
- **WHEN** the provider rejects the key during a turn
- **THEN** the chat shows that the key was rejected, the messages left are unchanged and editing still works

### Requirement: What leaves the machine is disclosed
The assistant settings screen and the assistant choice in the challenge picker SHALL state that prompts, attached file content and test output, and the files the assistant reads are sent to the chosen provider, and that nothing else leaves the machine.

#### Scenario: Turning the assistant on
- **WHEN** the candidate turns the assistant on in the picker
- **THEN** the picker names the provider and states what will be sent to it

### Requirement: Assistant settings screen
The interface SHALL provide an assistant settings screen, reachable from the challenge picker and the top bar, that shows whether the provider is usable and why not, and lets the candidate save or remove a Gemini API key. It MUST NOT display a saved key.

#### Scenario: Save a key
- **WHEN** the candidate enters a Gemini API key and saves it
- **THEN** the screen shows that a key is set, the input is cleared and the assistant becomes available in the picker

#### Scenario: Key from the environment
- **WHEN** the key is set in the environment
- **THEN** the screen says so and does not offer to change it

### Requirement: Assistant controls in the chat
While an attempt with an assistant is open, the chat SHALL show the context mode, a menu to choose the model tier for the next prompt (only tiers recorded for the attempt), the tokens used against the attempt's token cap, and how full the model's context window was on the last reply (the input tokens of its last model call against the recorded window size). After a reload, the menu SHALL show the tier of the last reply.

#### Scenario: Switching model
- **WHEN** the candidate picks the weak model in the chat and sends a prompt
- **THEN** that prompt is answered by the weak tier's model and its reply event records the weak tier and that model ID

#### Scenario: Context meter
- **WHEN** a reply ends whose last model call read 12,000 input tokens
- **THEN** the context meter shows about 12k against the window size
