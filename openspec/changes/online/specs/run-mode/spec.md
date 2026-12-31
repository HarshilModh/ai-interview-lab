# Spec Delta

## ADDED Requirements

### Requirement: Only a public hosted service is reachable from outside
Hosted mode SHALL accept connections from other computers only when it is set up for a public, encrypted address. In every other case, and always in local mode, the server SHALL accept connections only from the computer it runs on.

#### Scenario: Hosted mode while developing
- **WHEN** hosted mode is started for the address of the developer's own computer
- **THEN** other computers on the network get no connection

#### Scenario: Local mode with the setting
- **WHEN** local mode is started on a computer where the setting for the public service is present
- **THEN** other computers still get no connection

#### Scenario: Address without encryption
- **WHEN** hosted mode is set up to accept connections from outside, but its public address is not encrypted
- **THEN** it does not start, and the message names the setting

## REMOVED Requirements

### Requirement: Hosted mode stays on its own computer until it is put online
**Reason**: The limits per user that it waited for exist with this change.
**Migration**: Replaced by "Only a public hosted service is reachable from outside". Nothing changes for a hosted mode started on one's own computer.
