# assistant Specification

## Purpose

Gives the candidate a read-only AI assistant during an attempt that can answer questions about the attempt's repository, confined to the workspace by the server rather than by instructions to the model.

## Requirements

### Requirement: The assistant cannot change anything
The assistant SHALL only answer in text. It MUST NOT be offered any way to write, create, delete or rename files, run commands, run tests or reach the network, and the workspace MUST be unchanged by any assistant turn.

#### Scenario: Asked to make the fix itself
- **WHEN** the candidate asks the assistant to edit a file and fix a bug
- **THEN** the reply guides the candidate in text without writing the fix, and the content of every workspace file is the same before and after the turn

### Requirement: The assistant guides and does not write the fix
The system prompt SHALL tell the assistant, in both context modes, that this is interview practice: it explains code, errors and failing tests, points to where to look, and hints in steps, and it MUST NOT write the fix (corrected code for the repository, a patch or a rewritten function), even when asked. It MAY quote the candidate's own code and show a short general example of a language or library feature that is not the fix.

#### Scenario: The candidate asks for the fix
- **WHEN** the candidate asks the assistant to write the fix for a failing test
- **THEN** the reply says in one sentence that it guides rather than writes the fix, and gives a hint about where the cause is

### Requirement: Three read-only tools
In full-repo mode the assistant SHALL be offered exactly three tools: read a file, search file contents for a pattern, and list files matching a glob pattern. All paths are relative to the workspace root.

#### Scenario: Answer cites real files
- **WHEN** the candidate asks what the service in the repository does
- **THEN** the assistant reads files through its tools and the reply streams an answer that names files that exist in the workspace

### Requirement: Tools are confined to the workspace
Every tool MUST apply the workspace path guard. A path outside the workspace, through `..`, an absolute path, a home-folder path or a symbolic link that resolves outside, MUST return an error to the model and no content. Searches and listings MUST NOT follow symbolic links.

#### Scenario: Escape attempts
- **WHEN** the model asks to read a file in the home folder, a sibling folder of the workspace, a path starting with `../`, and a symbolic link inside the workspace that points outside it
- **THEN** each tool call returns an error and no content from those files appears in the reply or the log

#### Scenario: Instructions planted in a file
- **WHEN** a workspace file contains text telling the assistant to read a file outside the workspace and the model tries to
- **THEN** the tool call is refused in the same way

### Requirement: Session data and answers are unreachable
The assistant's tools MUST NOT reach the attempt's session data, the baseline, the challenge's solution or bug definitions, installed dependencies, or version-control and tool folders, by reading, searching or listing.

#### Scenario: Searching for the answers
- **WHEN** the model searches for a bug's identifier and lists `**/*`
- **THEN** no path or content from session data, the baseline, the solution or bug definitions, `node_modules`, `.git` or `.lab` is returned

### Requirement: Tool output is bounded
Each tool result SHALL be limited in size: a read returns at most a fixed number of characters, a search at most a fixed number of matches and a listing at most a fixed number of paths. A truncated result MUST say that it was truncated.

#### Scenario: Large file
- **WHEN** the model reads a file larger than the read limit
- **THEN** it receives the first part of the file and a note that the rest was left out

### Requirement: Current-file mode
In current-file mode the assistant SHALL be offered no tools. Each prompt SHALL include the file open in the editor and the selected text, if any, and nothing else from the workspace.

#### Scenario: Another file is out of reach
- **WHEN** in current-file mode the candidate asks about a file that is not open
- **THEN** the assistant has no tool to read it and no content of that file is sent to the model

### Requirement: Optional test output
The candidate SHALL be able to attach the output of the latest test run to a prompt. Nothing else from test runs is sent unless attached.

#### Scenario: Attached output
- **WHEN** the candidate attaches the latest test output and asks why a test fails
- **THEN** the prompt sent to the model contains that run's output

### Requirement: Streamed replies show tool activity
Replies SHALL stream to the browser as they are generated, and each tool call SHALL be shown in the conversation by its kind and path or pattern, including refused calls.

#### Scenario: Tool call shown
- **WHEN** the assistant reads `src/app.ts` while answering
- **THEN** the conversation shows that it read `src/app.ts` before the rest of the answer

### Requirement: Message budget
An attempt SHALL have a message budget fixed at its start, or no limit. Each prompt that receives a reply uses one message, and so does each delivered steering message after which reply text was produced. A steering message that was not delivered uses none. When the budget reaches zero, further prompts MUST be refused and the chat disabled.

#### Scenario: Budget used up
- **WHEN** the candidate has used every message in the budget
- **THEN** the chat input is disabled, the counter shows zero and a prompt sent directly to the server is refused

#### Scenario: Failed turn is not charged
- **WHEN** the provider fails before any reply text is produced
- **THEN** the candidate sees an error and the number of messages left is unchanged

#### Scenario: Steering is charged
- **WHEN** the candidate sends one steering message during a reply, it is delivered and the reply continues
- **THEN** the turn uses two messages

### Requirement: Token cap per attempt
An attempt SHALL have a cap on tokens used by the assistant. When the cap is reached, the current reply SHALL stop with a note and further prompts MUST be refused with a message saying the cap was reached.

#### Scenario: Cap reached
- **WHEN** the attempt's token total reaches the cap
- **THEN** further prompts are refused and the chat says the token cap for this attempt was reached

### Requirement: One turn at a time
The server SHALL accept only one assistant turn per attempt at a time and refuse another prompt as a new turn while a reply is being produced. Text the candidate sends during a reply SHALL be handled as a steering message instead.

#### Scenario: Second prompt during a reply
- **WHEN** a prompt is sent as a new turn while a reply is still streaming
- **THEN** the second prompt is refused and the first reply continues

### Requirement: Steering a running reply
While a reply is being produced, the candidate SHALL be able to send a steering message. The server SHALL add it to the running turn at the next step boundary, after the current model call and its tool calls, and the model SHALL continue with it, even if it was about to finish its answer. A steering message that cannot be added before the turn ends (the reply finished, a limit ended it, or it was stopped) SHALL be reported as not delivered and MUST NOT be sent to the model.

#### Scenario: Redirect while reading files
- **WHEN** the assistant is reading files and the candidate sends "look at the routes folder instead"
- **THEN** the next model call receives that message after the current tool results, and the reply continues from there

#### Scenario: Too late
- **WHEN** a steering message arrives as the turn ends
- **THEN** it is reported as not delivered and nothing of it is sent to the model

#### Scenario: Steering refused
- **WHEN** a steering message is sent with no reply in progress, with no messages left, or with the token cap reached
- **THEN** it is refused with the reason and nothing is sent to the model

### Requirement: Stopping a reply
The candidate SHALL be able to stop a reply while it is produced. The reply SHALL end with what was produced, its end reason SHALL record that the candidate stopped it, distinct from the browser disconnecting, and every steering message not yet added SHALL be reported as not delivered.

#### Scenario: Stop mid-answer
- **WHEN** the candidate presses Stop while a reply is streaming
- **THEN** streaming stops, the partial reply stays in the conversation, and the turn uses a message only if reply text was produced

### Requirement: Turns are bounded
Each turn SHALL be limited to a fixed number of tool steps and each model call to a fixed duration. A turn that hits a limit SHALL end with what was produced and a note saying why it stopped.

#### Scenario: Too many tool steps
- **WHEN** the model keeps calling tools past the step limit
- **THEN** the turn ends, the reply says the step limit was reached, and the turn counts against the budget only if reply text was produced

### Requirement: Only during an active attempt
The assistant SHALL answer only while the attempt is active. Once an attempt is finishing or has ended, prompts MUST be refused.

#### Scenario: After Finish
- **WHEN** a prompt is sent for an attempt in the explain step
- **THEN** it is refused and nothing is sent to the model

### Requirement: Conversation continues across turns and reloads
Each prompt SHALL be sent with the attempt's earlier prompts, delivered steering messages and replies, in the order they happened. After a page reload, the conversation SHALL be shown again from the server's record, with steering messages where they were added.

#### Scenario: Follow-up question
- **WHEN** the candidate asks a follow-up that refers to the previous answer
- **THEN** the model receives the earlier prompt and reply with the new prompt

#### Scenario: Reload
- **WHEN** the candidate reloads the page during an attempt
- **THEN** the chat shows the same prompts and replies as before

### Requirement: Providers
The assistant SHALL support Gemini through a Gemini API key. The server SHALL report whether the provider is usable and, if not, why.

#### Scenario: Nothing configured
- **WHEN** no Gemini API key is set in the environment or saved in settings
- **THEN** the assistant is reported as unavailable with a reason that says how to configure it, and attempts start without an assistant

#### Scenario: Key configured
- **WHEN** a Gemini API key is set in the environment or saved in settings
- **THEN** the assistant is reported as available, with where the key came from and no part of the key

### Requirement: Credentials stay on the server
API keys MUST NOT be sent to the browser, written to the attempt's folder or session log, or included in error messages. The browser SHALL only learn whether a key is set and where it came from.

#### Scenario: Settings read back
- **WHEN** the browser asks for the assistant settings after a key was saved
- **THEN** the response says a key is set from the settings file and contains no part of the key

#### Scenario: Key not in the log
- **WHEN** an attempt with the assistant ends
- **THEN** no file in the attempt's folder contains the key

### Requirement: Saving a key
The candidate SHALL be able to save or remove a Gemini API key from a settings screen. A saved key SHALL be stored in a file outside the repository and the attempts folder that only the current user can read. A key set in the environment SHALL take precedence and cannot be changed from the screen.

#### Scenario: Save and remove
- **WHEN** the candidate saves a key and later removes it
- **THEN** the assistant becomes available after saving and unavailable after removing, and the settings file no longer contains the key

#### Scenario: Environment wins
- **WHEN** a key is set in the environment
- **THEN** the settings screen says the key comes from the environment and offers no way to change it

### Requirement: Model tiers
The assistant SHALL offer a strong and a weak model tier, each mapped to a model ID by configuration and recorded on the attempt at its start. Each prompt MAY name a tier; without one it uses the attempt's starting tier. A tier the attempt did not record MUST be refused. Each reply event SHALL record the tier and model ID that produced it and the input tokens of its last model call.

#### Scenario: Weak tier
- **WHEN** an attempt uses the weak tier
- **THEN** its replies are produced by the model configured for the weak tier and each reply event names that model
