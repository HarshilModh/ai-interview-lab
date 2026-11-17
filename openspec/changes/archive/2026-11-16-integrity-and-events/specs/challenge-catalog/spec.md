# Spec Delta

## ADDED Requirements

### Requirement: Protected files
A challenge SHALL declare which of its files are protected: its test files and the configuration that decides which tests run and how.

#### Scenario: Declared for the movie watchlist challenge
- **WHEN** the movie watchlist challenge's definition is read
- **THEN** its test folder, test runner configuration and package manifest are declared as protected

## MODIFIED Requirements

### Requirement: Challenge verification
The system SHALL provide a verification command that fails with a clear message unless, for every challenge: the solution passes all tests; each bug applied alone fails exactly the tests it declares; all bugs applied together fail exactly the union of their declared tests; every declared test exists; every test file is covered by the protected files; and no bug changes a protected file.

#### Scenario: Healthy challenge
- **WHEN** verification is run on a correctly authored challenge
- **THEN** it reports success for each check

#### Scenario: A bug breaks an undeclared test
- **WHEN** a bug causes a test to fail that it does not declare
- **THEN** verification fails and names the bug and the test

#### Scenario: A bug breaks nothing
- **WHEN** a bug's change causes no test to fail
- **THEN** verification fails and names the bug

#### Scenario: Unprotected test file
- **WHEN** a test file is not covered by the challenge's protected files
- **THEN** verification fails and names the file

#### Scenario: A bug edits a protected file
- **WHEN** a bug's change touches a protected file
- **THEN** verification fails and names the bug and the file
