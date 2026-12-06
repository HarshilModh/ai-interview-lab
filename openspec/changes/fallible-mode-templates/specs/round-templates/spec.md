## ADDED Requirements

### Requirement: Round templates are files
A round format SHALL be a JSON file in the templates folder setting its id, name, summary, mode (bug-fix, staged or any), time limit (or none) and assistant rules (on or off, locked or not, context, budget, tier, style, fallible rate and cap). Adding a file SHALL add a template with no code change. The server MUST validate every template at start and refuse to start, naming the file and the problem, when one is invalid.

#### Scenario: Valid template added
- **WHEN** a valid template file is added to the templates folder and the server is restarted
- **THEN** the template appears in the template list

#### Scenario: Invalid template
- **WHEN** a template file has a fallible rate above zero but its assistant is unlocked, or a message budget of zero, or an unknown field
- **THEN** the server does not start and its message names the file and the field

#### Scenario: File name and id differ
- **WHEN** a template's id is not the same as its file name, or two files share an id
- **THEN** the server does not start and says so

### Requirement: Five templates ship
The system SHALL ship five templates: bug-fix with an open assistant, with a limited assistant (current file, 15 messages, weak model) and with an untrusted assistant (full repository, 20 messages, strong model), a staged build, and free practice (no timer, every assistant setting chosen by the candidate). Only the untrusted template SHALL have a fallible rate above zero.

#### Scenario: Listing
- **WHEN** the template list is requested
- **THEN** the five templates are returned with their names, summaries, time limits and assistant rules, and none of them carries a fallible rate, a cap or a seed

#### Scenario: Staged template without a staged challenge
- **WHEN** no installed challenge has mode staged
- **THEN** the staged template is listed as unavailable with the reason that no staged challenge exists yet, and an attempt cannot be started with it

### Requirement: A template is chosen when the attempt starts
Starting an attempt SHALL accept a template id. The template's mode MUST match the challenge's mode (a mode of any matches every challenge); otherwise the request is refused with a 400 and nothing is created. Without a template id an attempt SHALL start as it did before templates, with the assistant settings taken from the request and the challenge's time limit, and SHALL be recorded as having no template.

#### Scenario: Matching template
- **WHEN** an attempt is started on the movie watchlist challenge with the limited-assistant template
- **THEN** the attempt starts with a current-file assistant, 15 messages and the weak tier

#### Scenario: Wrong mode
- **WHEN** an attempt is started on a bug-fix challenge with the staged template
- **THEN** the request is refused with a 400 and no attempt is created

#### Scenario: Unknown template
- **WHEN** an attempt is requested with a template id that does not exist
- **THEN** the request is refused as not found and nothing is created

#### Scenario: No template
- **WHEN** an attempt is started without a template id
- **THEN** it starts as before, uses the challenge's time limit and its record names no template

### Requirement: Locked templates are enforced by the server
When a template's assistant rules are locked, its context mode, budget, model tier and on or off setting SHALL apply and MUST NOT be changed by the start request; only the provider may be chosen. A prompt naming another tier MUST be refused. A locked template with an assistant MUST NOT start when no provider is usable. An unlocked template's values are defaults the candidate may change.

#### Scenario: Start request tries to change a locked setting
- **WHEN** an attempt is started with the limited-assistant template and a request for full-repository context
- **THEN** the request is refused with a 400 and no attempt is created

#### Scenario: Tier cannot be switched
- **WHEN** a prompt names the strong tier in an attempt whose template locks the weak tier
- **THEN** the prompt is refused with a 400 and no message is used

#### Scenario: No provider for a locked template
- **WHEN** the open-assistant template is chosen and no provider has a key
- **THEN** the request is refused with the providers' reasons and no attempt is created

#### Scenario: Free practice
- **WHEN** the free practice template is chosen with the assistant off
- **THEN** the attempt starts without an assistant and without a timer

### Requirement: The template is recorded and fixed
The attempt's record SHALL hold the template's id, name and time limit, and the assistant settings the template produced, including its assistant style, whether the tier is locked and, for a fallible template, the rate and cap. These MUST NOT change for the life of the attempt, and editing a template file MUST NOT change a running attempt. The attempt's start event SHALL name the template and MUST NOT contain the rate or the cap.

#### Scenario: Template edited mid-attempt
- **WHEN** the budget in a template file is changed while an attempt that used it is active
- **THEN** that attempt keeps the budget it started with

#### Scenario: Hidden settings
- **WHEN** the status of an attempt that uses the untrusted template is requested
- **THEN** it says the assistant may be wrong and contains no rate, cap, seed or draw

### Requirement: Time limit and countdown
A round's time limit SHALL be its template's, or none. Only an attempt started with a template that sets a limit SHALL be timed: its deadline is its start time plus the limit, and while it is active its status SHALL report the seconds left, computed by the server so the count survives a reload. An attempt started without a template SHALL NOT be timed; the challenge's limit is used only for scoring, as before.

#### Scenario: Reload during the round
- **WHEN** the browser is reloaded twenty minutes into a 60-minute round
- **THEN** the status reports about forty minutes left

#### Scenario: No limit
- **WHEN** an attempt uses free practice
- **THEN** the status reports no time limit and no seconds left, and the attempt never finishes by itself

#### Scenario: No template
- **WHEN** an attempt is started without a template
- **THEN** it has no countdown and no deadline

### Requirement: The setup screen states whether the assistant may be wrong
For every template the description shown before an attempt starts SHALL state its rules in plain words (time, context, budget, model tier) and SHALL state whether the assistant may be wrong in that round: for a fallible template that it may sometimes give a plausible but wrong answer and will not say when, and otherwise that it is not made to give wrong answers but any AI can be wrong. It MUST NOT state how often or when.

#### Scenario: Untrusted template
- **WHEN** the candidate looks at the untrusted-assistant template
- **THEN** the description says the assistant may sometimes be wrong and will not say when, and shows no rate or number of flaws

#### Scenario: Open template
- **WHEN** the candidate looks at the open-assistant template
- **THEN** the description says the assistant is not made to give wrong answers and that any AI can be wrong
