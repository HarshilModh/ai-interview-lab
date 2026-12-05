# Spec Delta

## ADDED Requirements

### Requirement: Assistant settings are fixed at start
Starting an attempt SHALL accept the assistant settings (on or off, context mode, and optionally the starting tier and a budget of 1 to 200 or no limit) and record them with the token cap, provider, each tier's model ID and the context window size; unchosen values come from the configuration. These MUST NOT change for the life of the attempt, except the tier used for each prompt. When no provider is usable, the attempt SHALL start with the assistant off.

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
- **WHEN** an attempt is started with the assistant on but no provider is usable
- **THEN** the attempt starts with the assistant off and the response says why

### Requirement: Attempt status includes the assistant
The attempt's status SHALL include its assistant settings, the messages left and the tokens used, and SHALL NOT include any credential.

#### Scenario: After two prompts
- **WHEN** a candidate with a budget of 15 has sent two prompts that received replies
- **THEN** the status reports 13 messages left and the tokens used so far

### Requirement: Attempts without assistant settings
Attempts created before assistant settings existed SHALL be treated as having no assistant.

#### Scenario: Older attempt
- **WHEN** an attempt record with no assistant settings is loaded
- **THEN** its status reports the assistant as off and its report treats the round as having no assistant
