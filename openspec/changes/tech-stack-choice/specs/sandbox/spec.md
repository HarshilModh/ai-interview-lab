# Spec Delta

## ADDED Requirements

### Requirement: Java versions run in the sandbox
For a Java version, the sandbox SHALL provide the Java tools, the build tool and its packages without network access, both to scored runs and to the candidate's terminal, with the packages read-only.

#### Scenario: Running the tests by hand
- **WHEN** the candidate runs the build tool's test command in the terminal of a Java attempt
- **THEN** the code is compiled and the tests run without network access

#### Scenario: Starting the service
- **WHEN** the candidate starts the service from the terminal of a Java attempt and sends it a request
- **THEN** the service answers from its sample data

#### Scenario: Packages are read-only
- **WHEN** a command in the sandbox tries to change an installed package
- **THEN** it fails
