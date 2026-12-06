# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
