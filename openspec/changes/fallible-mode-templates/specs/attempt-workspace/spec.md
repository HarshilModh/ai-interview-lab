## MODIFIED Requirements

### Requirement: Starting an attempt
The system SHALL start an attempt for a chosen challenge, and optionally a chosen round template, by creating a fresh workspace containing the challenge's starting repository and starting the attempt's sandbox, and SHALL return the attempt's ID, its task text and its status. The template's rules decide the assistant settings and the time limit.

#### Scenario: Fresh workspace
- **WHEN** two attempts are started on the same challenge
- **THEN** each has its own workspace, and edits in one do not appear in the other

#### Scenario: Unknown challenge
- **WHEN** an attempt is requested for a challenge that does not exist
- **THEN** the request is rejected as not found and nothing is created

#### Scenario: With a template
- **WHEN** an attempt is started with a template
- **THEN** the status names the template and reports its time limit and assistant rules

### Requirement: Assistant settings are fixed at start
Starting an attempt SHALL accept the assistant settings (on or off, context mode, and optionally the provider, the starting tier and a budget of 1 to 200 or no limit) and record them with the token cap, the starting provider, each tier's model ID and the context window size, and the models and context window of every other usable provider; unchosen values come from the template, then the configuration. A locked template's values replace the request's, except the provider. Without a provider in the request, the configured default SHALL be used when usable, otherwise the first usable one in the order Gemini, Claude. A fallible template's record SHALL also hold the style, the fallible rate and the flaw cap, never sent to the browser. These MUST NOT change for the life of the attempt, except the provider, and the tier when it is not locked, used for each prompt. When no provider is usable, an attempt without a locked assistant SHALL start with the assistant off.

#### Scenario: Settings recorded
- **WHEN** an attempt is started with the assistant on in current-file mode
- **THEN** the attempt's record holds the assistant as on, current-file mode, the budget, the token cap, the tier, the provider, the model ID of each tier and the context window size

#### Scenario: Budget and tier chosen
- **WHEN** an attempt is started with the weak tier and no message limit
- **THEN** the record holds the weak tier and no budget, and prompts are never refused for lack of messages

#### Scenario: Invalid choice
- **WHEN** an attempt is started with a tier other than strong or weak, or a budget that is not a whole number from 1 to 200 or null
- **THEN** the request is refused with a 400 and no attempt is created

#### Scenario: Configuration changes mid-attempt
- **WHEN** the configured message budget or model changes while an attempt is active
- **THEN** that attempt keeps the budget and model it started with

#### Scenario: No provider
- **WHEN** an attempt is started without a template and with the assistant on but no provider is usable
- **THEN** the attempt starts with the assistant off and the response says why

#### Scenario: Provider chosen
- **WHEN** both providers are usable and an attempt is started with the assistant on and Claude as the provider
- **THEN** the record holds Claude as the provider and Claude's model ID for each tier

#### Scenario: Both providers recorded
- **WHEN** both providers are usable and an attempt is started with Claude as the provider
- **THEN** the record holds Claude as the starting provider and also holds Gemini's model ID for each tier and its context window, so a prompt can use either

#### Scenario: Default provider
- **WHEN** both providers are usable, the configured default is Claude, and an attempt is started without a provider
- **THEN** the record holds Claude as the provider

#### Scenario: Default provider not usable
- **WHEN** the configured default is Claude, only a Gemini key is set, and an attempt is started without a provider
- **THEN** the record holds Gemini as the provider

#### Scenario: Unknown or unusable provider
- **WHEN** an attempt is started with a provider the server does not know, or one that is not usable
- **THEN** the request is refused with a 400 that says why, and no attempt is created

#### Scenario: Hidden fallible settings
- **WHEN** an attempt is started with a fallible template
- **THEN** the record holds the rate and cap, and no response to the browser contains them
