# Spec Delta

## MODIFIED Requirements

### Requirement: Providers
The assistant SHALL support Gemini through a Gemini API key and Claude through an Anthropic API key. The server SHALL report, for each provider, whether it is usable and, if not, why. The assistant SHALL be available when at least one provider is usable.

#### Scenario: Nothing configured
- **WHEN** no Gemini or Anthropic API key is set in the environment or saved in settings
- **THEN** the assistant is reported as unavailable with a reason that says how to configure a provider, and attempts start without an assistant

#### Scenario: Key configured
- **WHEN** a Gemini API key is set in the environment or saved in settings
- **THEN** the assistant is reported as available, with where the key came from and no part of the key

#### Scenario: Only a Claude key
- **WHEN** an Anthropic API key is set and no Gemini key is
- **THEN** Claude is reported as usable, Gemini as unusable with the reason, and the assistant as available

#### Scenario: Both keys
- **WHEN** both keys are set
- **THEN** both providers are reported as usable, each with where its key came from

### Requirement: Saving a key
The candidate SHALL be able to save or remove the API key of each provider from a settings screen, each independently of the other. Saved keys SHALL be stored in a file outside the repository and the attempts folder that only the current user can read. A key set in the environment SHALL take precedence for its provider and cannot be changed from the screen.

#### Scenario: Save and remove
- **WHEN** the candidate saves a key and later removes it
- **THEN** the assistant becomes available after saving and unavailable after removing, and the settings file no longer contains the key

#### Scenario: Environment wins
- **WHEN** a key is set in the environment
- **THEN** the settings screen says the key comes from the environment and offers no way to change it

#### Scenario: Keys are independent
- **WHEN** a Gemini key is saved and the candidate then saves and later removes an Anthropic key
- **THEN** the Gemini key is still saved and Gemini stays usable throughout

#### Scenario: One key from the environment, one saved
- **WHEN** the Anthropic key is set in the environment and the candidate saves a Gemini key
- **THEN** the Gemini key is saved, and the Anthropic key still cannot be changed from the screen

### Requirement: Model tiers
The assistant SHALL offer a strong and a weak model tier for each provider, each mapped to a model ID by configuration and recorded on the attempt at its start. Each prompt MAY name a tier; without one it uses the attempt's starting tier. A tier the attempt did not record MUST be refused. Each reply event SHALL record the tier and model ID that produced it and the input tokens of its last model call.

#### Scenario: Weak tier
- **WHEN** an attempt uses the weak tier
- **THEN** its replies are produced by the model configured for the weak tier and each reply event names that model

#### Scenario: Claude tiers
- **WHEN** an attempt uses Claude with no model settings in the configuration
- **THEN** its strong tier is Claude Sonnet 5.5 and its weak tier is Claude Haiku 5.5, and both model IDs are recorded on the attempt

## ADDED Requirements

### Requirement: Provider per prompt
An attempt SHALL record, at its start, the models and context window of every provider that is usable then. Each prompt MAY name one of those providers; without one it uses the attempt's starting provider. A provider the attempt did not record MUST be refused with a 400, and a recorded provider that is no longer usable SHALL be refused with a reason naming it; neither SHALL be charged.

#### Scenario: Default changes mid-attempt
- **WHEN** an attempt started with Claude and the configured default provider is then changed to Gemini
- **THEN** a prompt that names no provider is still answered by Claude

#### Scenario: Switch provider between prompts
- **WHEN** both providers were usable at the start, the first prompt is answered by Claude and the second prompt names Gemini
- **THEN** the second reply is produced by the Gemini model recorded for the tier, its reply event names Gemini, the model sees the first prompt and reply, and both prompts count against the same budget

#### Scenario: Provider not recorded
- **WHEN** an attempt started when only Gemini was usable, a Claude key is saved later, and a prompt names Claude
- **THEN** the prompt is refused with a 400 and nothing is charged

#### Scenario: Key removed mid-attempt
- **WHEN** the key of the provider a prompt names is removed while the attempt is active
- **THEN** that prompt is refused with a reason saying that provider is no longer available, the messages left are unchanged, and a prompt naming the other provider still works

### Requirement: One conversation across providers
The conversation history SHALL be shared across providers: a provider answering a prompt sees the earlier prompts and replies, whichever provider produced them. Each reply event SHALL record its provider. The message budget and the token cap SHALL apply to the attempt as a whole.

#### Scenario: History carries over
- **WHEN** Claude answered the first prompt and the second prompt names Gemini
- **THEN** the request to Gemini contains the first prompt and Claude's reply

#### Scenario: Shared limits
- **WHEN** one prompt is answered by Claude and the next by Gemini
- **THEN** both count against the same message budget and token cap

### Requirement: Provider errors are explained
When a provider call fails, the candidate SHALL see a message written by the server that names the provider and says what to check (the key, rate limits or credit, the configured model, the connection, or the provider being busy). The message MUST NOT contain the provider's raw error or any part of a key.

#### Scenario: Invalid Anthropic key
- **WHEN** a prompt is sent with Claude and Anthropic refuses the key
- **THEN** the reply ends with an error that names Anthropic and says to check the key, no message is charged, and neither the error nor the server's console output contains the key

#### Scenario: Provider busy
- **WHEN** the provider answers that it is overloaded before any reply text
- **THEN** the reply ends with an error saying the provider is busy and to try again, and no message is charged

### Requirement: Declined requests
When the provider declines a request on safety grounds, the reply SHALL end with an end reason recording that it was declined, distinct from an error, and a note saying the provider declined it. The decline SHALL be charged only if reply text was produced before it.

#### Scenario: Declined before any text
- **WHEN** Claude declines a prompt before producing any reply text
- **THEN** the reply event records that the request was declined, the chat shows a note saying so, and the messages left are unchanged

#### Scenario: Declined after some text
- **WHEN** Claude declines part-way through a reply
- **THEN** the reply ends with the text produced so far and the note, and one message is charged
