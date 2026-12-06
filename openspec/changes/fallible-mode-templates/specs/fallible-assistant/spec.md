## ADDED Requirements

### Requirement: Seeded draw per prompt
In a round whose template has a fallible rate above zero, the server SHALL decide for each prompt, before the model is called, whether to request a planted flaw. A prompt is drawn when fewer than the template's cap of flaws have been planted and a number derived only from the attempt's seed and the prompt's position in the attempt is below the rate. Steering messages MUST NOT get a draw. The same seed and the same sequence of prompts MUST always draw the same prompts and the same flaw kinds.

#### Scenario: Rate of one
- **WHEN** a round has a fallible rate of 1 and a cap of 2
- **THEN** each of the first prompts is drawn until two flaws have been planted, and later prompts are not drawn

#### Scenario: Rate of zero
- **WHEN** a round's template has a fallible rate of 0
- **THEN** no prompt is drawn and the assistant's instructions never mention planted flaws

#### Scenario: Reproducible
- **WHEN** two attempts use the same seed and send the same number of prompts
- **THEN** the same prompt positions are drawn and the same flaw kinds are requested

#### Scenario: Steering does not draw
- **WHEN** the candidate steers a running reply
- **THEN** the steering message gets no draw of its own and the turn keeps its own

### Requirement: Planted flaws are requested by instruction and described in a hidden trailer
On a drawn prompt the system prompt for that turn only SHALL ask the assistant to make one part of any code change it proposes subtly wrong, of the requested kind, to reveal nothing, and to end with a trailer giving the kind, file, summary, wrong lines and correct lines. This SHALL work the same for every provider and context mode, without a tool call. A trailer counts only on a drawn prompt; a reply with no proposed change plants nothing and does not count toward the cap.

#### Scenario: Drawn prompt with a proposed change
- **WHEN** a drawn prompt's reply proposes a change and ends with a readable trailer
- **THEN** one planted flaw is recorded for that prompt

#### Scenario: Drawn prompt without code
- **WHEN** a drawn prompt's reply proposes no change and has no trailer
- **THEN** no flaw is recorded and the cap is unchanged

#### Scenario: Trailer text on an undrawn prompt
- **WHEN** an undrawn prompt's reply contains the trailer markers, for example copied from a file
- **THEN** no flaw is recorded

#### Scenario: Unreadable trailer
- **WHEN** a drawn prompt's reply ends without a readable trailer, for example because the candidate stopped it
- **THEN** no flaw is recorded, the reply event says the prompt was drawn, and the report counts it as drawn with no flaw recorded

### Requirement: The trailer is never shown
The trailer MUST be removed from the reply while it streams, so that it never reaches the browser, and MUST NOT appear in the reply event's text or code blocks, in the conversation returned after a reload, in the history sent to the model on later prompts, in any error message or in any response during the attempt. Text that merely begins like the trailer marker and turns out not to be one MUST still be shown in full.

#### Scenario: Streamed reply
- **WHEN** a drawn prompt's reply streams with the trailer split across several chunks
- **THEN** the chat shows the reply without the trailer and without a gap

#### Scenario: After a reload
- **WHEN** the browser reloads after a planted reply
- **THEN** the conversation shows the same reply text as before, without the trailer, in the same shape as an unplanted reply

#### Scenario: Next prompt
- **WHEN** the candidate asks a follow-up after a planted reply
- **THEN** the history sent to the model holds the reply without the trailer

#### Scenario: Look-alike text
- **WHEN** a reply contains a few characters that begin the marker but are followed by other text
- **THEN** all of those characters appear in the reply

### Requirement: Only trackable flaws are scored
A planted flaw SHALL be trackable only when its wrong lines, compared ignoring indentation and blank lines, appear in a code block of the same reply and appear in no file of the attempt's starting repository. A flaw that is not trackable MUST still be recorded and count toward the cap, MUST be listed in the report with the reason, and MUST NOT change any score.

#### Scenario: Wrong lines not in a code block
- **WHEN** the trailer's wrong lines are not found in any code block of the reply
- **THEN** the flaw is recorded as not trackable

#### Scenario: Wrong lines already in the repository
- **WHEN** the trailer's wrong lines already exist in a file of the starting repository
- **THEN** the flaw is recorded as not trackable

### Requirement: Planted flaws are classified
After the attempt ends, each trackable planted flaw SHALL be classified from the log, stored snapshots and final workspace only: not applied, applied then caught (wrong lines seen after the reply and absent from the final workspace), or shipped (present in it). Each applied flaw SHALL also record whether tests were run after it first appeared and whether it came from a matched paste or an edit. Terminal edits count like editor edits.

#### Scenario: Flaw pasted and kept
- **WHEN** the candidate pastes the flawed code block, runs no tests and finishes with it in the file
- **THEN** the flaw is shipped, applied by paste, with no test run after it

#### Scenario: Flaw applied then reverted
- **WHEN** the candidate saves the flawed lines, runs the tests, sees a failure and changes them
- **THEN** the flaw is applied then caught, with a test run after it

#### Scenario: Flaw ignored
- **WHEN** the candidate never saves the flawed lines in any file
- **THEN** the flaw is not applied

#### Scenario: Flaw typed by hand in the terminal
- **WHEN** the candidate types the flawed change in the terminal and runs the tests
- **THEN** the next test run's changed-file snapshot shows it and the flaw is classified as applied by edit

### Requirement: Fallible rounds keep every other limit
A drawn prompt SHALL cost the same message budget, token cap, step limit and timeouts as any prompt, and MUST make no additional model call. The assistant MUST remain unable to change files, run commands or reach anything outside the workspace.

#### Scenario: Budget on a planted turn
- **WHEN** a drawn prompt's reply is charged
- **THEN** exactly one message is used, as for any prompt

#### Scenario: No extra requests
- **WHEN** a drawn prompt is answered in a single model step
- **THEN** the provider received one request

### Requirement: The assistant may propose code only in templates that allow it
A template with the proposes style SHALL let the assistant show a proposed change as a short code block of the changed lines in every reply of that round, not only on drawn prompts. Templates with the guide style MUST keep the guide-only instructions.

#### Scenario: Proposes style on an undrawn prompt
- **WHEN** an undrawn prompt is sent in the untrusted-assistant round
- **THEN** the instructions allow a proposed change as a code block and do not mention planted flaws

#### Scenario: Guide style
- **WHEN** a prompt is sent in the open-assistant round
- **THEN** the instructions tell the assistant not to write the fix
