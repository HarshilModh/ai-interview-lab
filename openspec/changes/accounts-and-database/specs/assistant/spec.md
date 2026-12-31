# Spec Delta

## MODIFIED Requirements

### Requirement: Saving a key
The candidate SHALL be able to save or remove the API key of each provider from a settings screen, each independently of the other. In local mode, saved keys SHALL be stored in a file outside the repository and the attempts folder that only the current user can read, and a key set in the environment SHALL take precedence for its provider and cannot be changed from the screen. In hosted mode, saved keys belong to the account.

#### Scenario: Save and remove
- **WHEN** the candidate saves a key and later removes it
- **THEN** the assistant becomes available after saving and unavailable after removing, and the key is no longer stored

#### Scenario: Environment wins
- **WHEN** a key is set in the environment in local mode
- **THEN** the settings screen says the key comes from the environment and offers no way to change it

#### Scenario: Keys are independent
- **WHEN** a Gemini key is saved and the candidate then saves and later removes an Anthropic key
- **THEN** the Gemini key is still saved and Gemini stays usable throughout

#### Scenario: One key from the environment, one saved
- **WHEN** the Anthropic key is set in the environment in local mode and the candidate saves a Gemini key
- **THEN** the Gemini key is saved, and the Anthropic key still cannot be changed from the screen

## ADDED Requirements

### Requirement: Each account uses its own keys
In hosted mode a prompt or a narrative SHALL use only a key saved by the account that owns the round. Keys in the server's environment or in the settings file of local mode MUST NOT be used, and the reason shown without a key SHALL say to save one in the settings.

#### Scenario: Key on the server
- **WHEN** the server's environment holds a Gemini key and an account without a key of its own opens the settings
- **THEN** Gemini is shown as not usable, and no prompt can be sent with the server's key

#### Scenario: Two accounts
- **WHEN** two accounts with different keys send prompts at the same moment
- **THEN** each is answered with its own key

### Requirement: Keys of accounts are encrypted
In hosted mode a saved key SHALL be stored encrypted, with a secret that is not in the database. A stored key MUST NOT be usable for another account or another provider, and MUST NOT appear in an answer, a log or an error message.

#### Scenario: Copy of the database
- **WHEN** somebody has the content of the database without the server's secret
- **THEN** they cannot read any saved key

#### Scenario: Moved to another account
- **WHEN** a stored key is copied in the database to another account
- **THEN** it cannot be read there, and that account is treated as having no key

#### Scenario: Secret was changed
- **WHEN** a stored key can no longer be read because the server's secret was changed
- **THEN** the settings say that the key has to be saved again, and the rest of the application works
