# Spec Delta

## MODIFIED Requirements

### Requirement: Choosing a challenge
The interface SHALL show the available challenges, each with its title, its one-line summary, its stack and how many bugs it draws, and let the candidate start an attempt on one. Before starting, it SHALL let the candidate choose whether the round has an assistant and, if so, its context mode (full repo or current file), the starting model tier (strong or weak, with each model's name) and the message budget (10, 20, 40, the configured default, or no limit). When no provider is usable, the assistant choice SHALL be disabled with the reason and a link to the assistant settings.

#### Scenario: Start from the picker
- **WHEN** the candidate picks any listed challenge and starts
- **THEN** the editor view opens for a new attempt on that challenge with its task visible

#### Scenario: Challenges can be told apart
- **WHEN** the picker lists several challenges on the same stack
- **THEN** each card shows its own summary under the title

#### Scenario: Start with the assistant
- **WHEN** the candidate turns the assistant on, picks full repo and starts
- **THEN** the editor view opens with the chat panel available and the messages-left counter showing the full budget

#### Scenario: No provider configured
- **WHEN** no provider is usable
- **THEN** the assistant choice is off and disabled, and the picker says how to set up a key
