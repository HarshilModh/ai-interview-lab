# practice-ide Specification

## Purpose

The browser interface a candidate uses during a practice attempt: choosing a challenge, reading the task, editing code, running tests and seeing the score.

## Requirements

### Requirement: Choosing a challenge
The interface SHALL show the available challenges and let the candidate start an attempt on one. Before starting, it SHALL let the candidate choose whether the round has an assistant and, if so, its provider (when more than one is usable, defaulting to the configured one), its context mode (full repo or current file), the starting model tier (strong or weak, with each model's name for the chosen provider) and the message budget (10, 20, 40, the configured default, or no limit). When no provider is usable, the assistant choice SHALL be disabled with the reason and a link to the assistant settings.

#### Scenario: Start from the picker
- **WHEN** the candidate picks the movie watchlist challenge and starts
- **THEN** the editor view opens for a new attempt with the task visible

#### Scenario: Start with the assistant
- **WHEN** the candidate turns the assistant on, picks full repo and starts
- **THEN** the editor view opens with the chat panel available and the messages-left counter showing the full budget

#### Scenario: No provider configured
- **WHEN** no provider is usable
- **THEN** the assistant choice is off and disabled, and the picker says how to set up a key

#### Scenario: Choose the provider
- **WHEN** both providers are usable and the candidate turns the assistant on
- **THEN** the picker offers Gemini and Claude with the configured default selected, the tier choice shows the chosen provider's model names, and the disclosure line names both providers, since either can answer during the attempt

#### Scenario: One provider usable
- **WHEN** only Claude is usable and the candidate turns the assistant on
- **THEN** the picker shows Claude as the provider without a choice and starts the attempt with Claude

### Requirement: Task and tickets
The interface SHALL show the challenge's task text and its tickets throughout the attempt, in a panel the candidate can collapse.

#### Scenario: Tickets stay available
- **WHEN** the candidate is editing a file
- **THEN** the tickets can still be read without leaving the editor

### Requirement: File tree and editor tabs
The interface SHALL show the workspace's file tree, open files in editor tabs with syntax highlighting, and let the candidate create a new file.

#### Scenario: Open two files
- **WHEN** the candidate opens two files from the tree
- **THEN** both are open in tabs and switching tabs keeps each file's unsaved edits

### Requirement: Saving
The interface SHALL save the active file with Ctrl+S or Cmd+S, and SHALL mark tabs that have unsaved changes.

#### Scenario: Unsaved marker
- **WHEN** the candidate edits a file
- **THEN** its tab shows an unsaved marker until it is saved

#### Scenario: Save fails
- **WHEN** a save is refused or the server cannot be reached
- **THEN** the tab stays marked unsaved and an error is shown

### Requirement: Running tests
The interface SHALL provide a Run Tests control that saves any unsaved files, starts a run, shows the streamed output and then the per-test results, and is disabled while a run is in progress.

#### Scenario: Run with unsaved edits
- **WHEN** the candidate presses Run Tests with unsaved edits
- **THEN** the edits are saved first and the run reflects them

#### Scenario: Results shown
- **WHEN** a run finishes
- **THEN** each test is listed as passed or failed, and a failed test's message can be read

### Requirement: Live score
The interface SHALL show the current score in the top bar, update it after every scored run, and show regressions when there are any.

#### Scenario: Score updates
- **WHEN** a run finishes with one more target test passing than before
- **THEN** the top bar's score increases by one without a page reload

### Requirement: Sandbox status
The interface SHALL show whether the attempt's sandbox is running. When the sandbox engine is unavailable or setup is incomplete, it SHALL show a blocking message that says what to do, and SHALL NOT offer to run anything.

#### Scenario: Engine stopped
- **WHEN** the sandbox engine is not running
- **THEN** a blocking message tells the candidate to start it, and starting an attempt and running tests are unavailable

### Requirement: Ending an attempt
The interface SHALL let the candidate finish the attempt after a confirmation that offers Finish and Abandon, and SHALL then show the explain step when there is something to explain, followed by the report, with editing and Run Tests disabled.

#### Scenario: End attempt
- **WHEN** the candidate confirms Finish
- **THEN** the final run's progress is shown, files become read-only, and the explain step or the report follows

#### Scenario: Abandon
- **WHEN** the candidate chooses Abandon and confirms
- **THEN** the report is shown, marked as abandoned

### Requirement: Resuming after a reload
The interface SHALL return to the current attempt after a page reload.

#### Scenario: Reload mid-attempt
- **WHEN** the page is reloaded during an attempt
- **THEN** the same attempt's files, task and last score are shown

### Requirement: Terminal tab
The interface SHALL provide a Terminal tab beside the Tests tab in the bottom panel, with the ability to open a second terminal, and SHALL keep a terminal's session and scrollback when the candidate switches tabs.

#### Scenario: Switching tabs
- **WHEN** the candidate starts a command in the terminal, switches to Tests and back
- **THEN** the command is still running and earlier output is still shown

#### Scenario: Second terminal
- **WHEN** the candidate opens a second terminal
- **THEN** both shells are usable independently

#### Scenario: Ended attempt
- **WHEN** the attempt has ended
- **THEN** the Terminal tab shows that the terminal is closed and accepts no input

### Requirement: Notice when protected files were not used
When a run reports protected files that differed, the interface SHALL show, with the results, which files were not used and that the workspace copies were left as they are.

#### Scenario: Edited test
- **WHEN** the candidate edits a test file and presses Run Tests
- **THEN** a notice names the file, says the original was used for scoring, and points to the terminal for running the edited version

### Requirement: Files changed outside the editor
The interface SHALL refresh the file tree after terminal commands and on request, reload an open file that changed on disk when it has no unsaved edits, and ask before overwriting when it does.

#### Scenario: File created in the terminal
- **WHEN** the candidate creates a file from the terminal
- **THEN** it appears in the file tree without a page reload

#### Scenario: Clean tab reloads
- **WHEN** an open file with no unsaved edits is changed from the terminal
- **THEN** the editor shows the new content

#### Scenario: Unsaved tab conflicts
- **WHEN** an open file with unsaved edits is changed from the terminal and the candidate saves
- **THEN** the interface asks whether to overwrite the file on disk or reload it, and does neither until the candidate chooses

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

### Requirement: Theme toggle in the top bar
The top bar SHALL contain a control that switches between light and dark, labelled for assistive technology with the theme it switches to.

#### Scenario: Toggle during an attempt
- **WHEN** the candidate switches theme while editing a file with unsaved changes and a terminal running a command
- **THEN** the theme changes, the unsaved changes and the editor's undo history are kept, and the terminal's session and scrollback are kept

### Requirement: Editor and terminal follow the theme
The code editor and the terminal SHALL use colour themes derived from the product's palette for both light and dark, including syntax colours, selection, cursor and the terminal's sixteen colours.

#### Scenario: Readable in both themes
- **WHEN** a TypeScript file is open and a coloured command output is in the terminal
- **THEN** code and output are readable in both themes, with the syntax and terminal colours meeting the contrast floor against their backgrounds

### Requirement: Explain step
The interface SHALL show each fixed ticket with a text box for the candidate's explanation, a count of characters remaining, and controls to submit or skip.

#### Scenario: Submit
- **WHEN** the candidate fills in the explanations and submits
- **THEN** the report is shown with those explanations

#### Scenario: Files can be consulted
- **WHEN** the candidate is in the explain step
- **THEN** the workspace files can still be opened read-only

### Requirement: Report view
The interface SHALL show the report of an ended attempt: final score, readiness band, each area with its score, rule and evidence, each ticket as fixed or missed with its fix, and the suggestions.

#### Scenario: Evidence is visible
- **WHEN** the candidate looks at an area in the report
- **THEN** the rule that applied and the measured values are shown

#### Scenario: Reopening later
- **WHEN** the candidate opens an ended attempt again
- **THEN** the same report is shown

#### Scenario: Back to challenges
- **WHEN** the candidate is done reading
- **THEN** they can return to the challenge picker or browse the attempt's files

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
The interface SHALL provide an assistant settings screen, reachable from the challenge picker and the top bar, that shows each provider with whether it is usable and why not, and lets the candidate save or remove the Gemini API key and the Anthropic API key separately. It SHALL state that requests to a provider are billed to the candidate's own account with that provider. It MUST NOT display a saved key.

#### Scenario: Save a key
- **WHEN** the candidate enters a Gemini API key and saves it
- **THEN** the screen shows that a key is set, the input is cleared and the assistant becomes available in the picker

#### Scenario: Key from the environment
- **WHEN** the key is set in the environment
- **THEN** the screen says so and does not offer to change it

#### Scenario: Save an Anthropic key
- **WHEN** the candidate enters an Anthropic API key in the Claude section and saves it
- **THEN** the Claude section shows that a key is set, its input is cleared, the Gemini section is unchanged, and Claude becomes available in the picker

### Requirement: Assistant controls in the chat
While an attempt with an assistant is open, the chat SHALL show the context mode, a menu to choose the model tier for the next prompt (only tiers recorded for the attempt), the tokens used against the attempt's token cap, and how full the model's context window was on the last reply (the input tokens of its last model call against the recorded window size). After a reload, the menu SHALL show the tier of the last reply.

#### Scenario: Switching model
- **WHEN** the candidate picks the weak model in the chat and sends a prompt
- **THEN** that prompt is answered by the weak tier's model and its reply event records the weak tier and that model ID

#### Scenario: Context meter
- **WHEN** a reply ends whose last model call read 12,000 input tokens
- **THEN** the context meter shows about 12k against the window size

### Requirement: Switching provider while chatting
When the attempt recorded more than one provider, the chat panel SHALL let the candidate choose the provider for the next prompt, next to the model tier, showing each provider's model names. The choice SHALL start at the provider of the last reply (or the attempt's starting provider), apply to the following prompts until changed, and not be offered when only one provider was recorded. The context meter SHALL use the context window of the provider and model that answered last.

#### Scenario: Switch provider
- **WHEN** both providers are recorded and the candidate selects Gemini and sends a prompt after an answer from Claude
- **THEN** the prompt is sent naming Gemini, the reply is shown as coming from Gemini's model, and the choice stays on Gemini for the next prompt

#### Scenario: One provider recorded
- **WHEN** the attempt recorded only one provider
- **THEN** the chat panel shows no provider choice

#### Scenario: Reload keeps the choice
- **WHEN** the page is reloaded after a reply from Claude
- **THEN** the provider choice shows Claude again
