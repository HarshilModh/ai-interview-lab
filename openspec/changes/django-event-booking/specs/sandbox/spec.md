# Spec Delta

## ADDED Requirements

### Requirement: Python challenges run in the sandbox
For a Python challenge, the sandbox SHALL provide Python and the challenge's packages without network access, both to scored runs and to the candidate's terminal, with the packages read-only.

#### Scenario: Running the tests by hand
- **WHEN** the candidate runs the test runner in the terminal of a Python attempt
- **THEN** the tests run without network access

#### Scenario: Packages are read-only
- **WHEN** a command in the sandbox tries to change an installed package
- **THEN** it fails
