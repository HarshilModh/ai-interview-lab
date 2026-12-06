## MODIFIED Requirements

### Requirement: Choosing a challenge
The interface SHALL show the available challenges and round templates and let the candidate start an attempt on one challenge with one template. Each template SHALL be described by its rules in plain words, including whether the assistant may be wrong. For any template with an assistant the candidate MAY choose the provider when more than one is usable, defaulting to the configured one. For free practice the candidate SHALL also choose whether the round has an assistant and, if so, its context mode, the starting tier (with each model's name for the chosen provider) and the budget (10, 20, 40, the configured default, or no limit). An unusable template SHALL be shown as unavailable with the reason: the staged template while no staged challenge exists, and any template with an assistant while no provider is usable, with a link to the settings.

#### Scenario: Start from the picker
- **WHEN** the candidate picks the movie watchlist challenge and a template and starts
- **THEN** the editor view opens for a new attempt with the task visible

#### Scenario: Start with the assistant
- **WHEN** the candidate turns the assistant on, picks full repo and starts
- **THEN** the editor view opens with the chat panel available and the messages-left counter showing the full budget

#### Scenario: Start with a locked template
- **WHEN** the candidate picks the limited-assistant template
- **THEN** the picker shows current file only, 15 messages and the weak model as fixed, with no controls to change them

#### Scenario: Free practice with the assistant
- **WHEN** the candidate picks free practice, turns the assistant on, picks full repo and starts
- **THEN** the editor view opens with the chat panel available and the messages-left counter showing the full budget

#### Scenario: No provider configured
- **WHEN** no provider is usable
- **THEN** templates with an assistant are unavailable with the reason and a link to the settings, and free practice starts without an assistant

#### Scenario: Choose the provider
- **WHEN** both providers are usable and the candidate picks a template with an assistant, or turns the assistant on in free practice
- **THEN** the picker offers Gemini and Claude with the configured default selected, the tier choice in free practice shows the chosen provider's model names, and the disclosure line names both providers, since either can answer during the attempt

#### Scenario: One provider usable
- **WHEN** only Claude is usable and the candidate starts a round with an assistant
- **THEN** the picker shows Claude as the provider without a choice and starts the attempt with Claude

#### Scenario: Staged template
- **WHEN** no staged challenge exists
- **THEN** the staged template is shown as unavailable because it needs a staged challenge, which is not built yet

## ADDED Requirements

### Requirement: Countdown in the top bar
For a timed round the top bar SHALL show the time left, counted down from the server's value and correct after a reload, with a warning style in the last five minutes. When it reaches zero, or the server refuses an action because time is up, the interface SHALL say that time ran out and move to the finishing view. A round with no limit SHALL show no timer.

#### Scenario: Counting down
- **WHEN** an attempt with a 60-minute limit has been open for ten minutes
- **THEN** the top bar shows about fifty minutes left

#### Scenario: Last five minutes
- **WHEN** four minutes are left
- **THEN** the countdown is shown in the warning style

#### Scenario: Time is up
- **WHEN** the time left reaches zero
- **THEN** the interface says time ran out and shows the final run and then the explain step, as after Finish

#### Scenario: Free practice
- **WHEN** the attempt uses free practice
- **THEN** the top bar shows no timer

### Requirement: The chat says when the assistant may be wrong
In a round whose assistant may be wrong the chat SHALL show a standing note saying so, without saying when or how often. When the template locks the model tier the chat MUST NOT offer a tier menu.

#### Scenario: Untrusted round
- **WHEN** the candidate opens the chat in the untrusted-assistant round
- **THEN** the chat says the assistant may sometimes be wrong and offers no tier menu

#### Scenario: Open round
- **WHEN** the candidate opens the chat in the open-assistant round
- **THEN** no standing warning about wrong answers is shown

### Requirement: Report view shows planted flaws
The report view SHALL show the planted-flaw section of an ended fallible round and the name of the template, and SHALL show nothing about planted flaws for other rounds.

#### Scenario: Flaws visible after the end
- **WHEN** the candidate opens the report of an ended untrusted-assistant round
- **THEN** each planted flaw is shown with its kind, what was wrong and its outcome
