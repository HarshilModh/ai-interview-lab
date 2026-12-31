# Spec Delta

## ADDED Requirements

### Requirement: Hosted mode stays on its own computer until it is put online
Until limits per user exist, hosted mode SHALL accept connections only from the computer it runs on, although it has accounts.

#### Scenario: Request from another computer
- **WHEN** another computer on the network opens the address of a server in hosted mode
- **THEN** it gets no connection

### Requirement: Each mode asks only for its own settings
The accounts, the database and their settings SHALL belong to hosted mode only. Local mode MUST NOT read them, load their libraries or contact them, even when they are configured.

#### Scenario: Hosted settings present
- **WHEN** the settings for the database and for signing in are present and a round is played in local mode
- **THEN** no sign-in is asked for, the round is stored on this computer, and neither service is contacted

## REMOVED Requirements

### Requirement: Hosted mode stays private until it has accounts
**Reason**: Hosted mode has accounts with this change, but it still lacks what it needs to be open to the public.
**Migration**: Replaced by "Hosted mode stays on its own computer until it is put online".
