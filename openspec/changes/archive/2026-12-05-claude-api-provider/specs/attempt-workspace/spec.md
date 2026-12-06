# Spec Delta

## MODIFIED Requirements

### Requirement: Assistant settings are fixed at start
Starting an attempt SHALL accept the assistant settings (on or off, context mode, and optionally the provider, the starting tier and a budget of 1 to 200 or no limit) and record them with the token cap, the starting provider, each tier's model ID and the context window size, and the models and context window of every other provider that is usable; unchosen values come from the configuration. Without a provider in the request, the configured default provider SHALL be used when it is usable, otherwise the first usable provider in the order Gemini, Claude. These MUST NOT change for the life of the attempt, except the provider and tier used for each prompt. When no provider is usable, the attempt SHALL start with the assistant off.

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
