# Spec Delta

## ADDED Requirements

### Requirement: Nominal time limit
A challenge SHALL declare a nominal time limit in minutes.

#### Scenario: Declared
- **WHEN** the movie watchlist challenge's definition is read
- **THEN** it declares a time limit of 60 minutes

### Requirement: Answers are revealed only after the end
The location of each bug, its kind and its fix SHALL be available to the candidate in the report of an attempt that has ended, and MUST NOT be available for an attempt that is active or finishing.

#### Scenario: After the end
- **WHEN** the report of an ended attempt is requested
- **THEN** it includes each bug's file, kind and fix

#### Scenario: During the explain step
- **WHEN** any response is requested for an attempt in the explain step
- **THEN** it names which tickets are fixed, and contains no bug location or fix
