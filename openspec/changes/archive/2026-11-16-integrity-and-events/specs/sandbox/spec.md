# Spec Delta

## ADDED Requirements

### Requirement: Outdated image is reported
When the sandbox image was built by an earlier version than the application requires, the system SHALL report that setup must be run, and SHALL NOT start attempts or runs with it.

#### Scenario: Image from an earlier version
- **WHEN** the installed image is older than the application requires and an attempt is requested
- **THEN** the request is refused with a message that names the setup command

#### Scenario: After setup
- **WHEN** setup has been run
- **THEN** the image is reported as current
