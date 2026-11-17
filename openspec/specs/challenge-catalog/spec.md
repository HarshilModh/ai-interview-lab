# challenge-catalog Specification

## Purpose

Defines what a practice challenge is made of (a correct solution, seeded bugs with tickets, and the tests each bug breaks) and guarantees that each challenge behaves as it claims.

## Requirements

### Requirement: Challenge listing
The system SHALL list the available challenges with each one's ID, title, stack, mode and number of bugs.

#### Scenario: Listing challenges
- **WHEN** the list of challenges is requested
- **THEN** the movie watchlist challenge appears with its title, stack, mode and a bug count of six

### Requirement: Challenge definition
A bug-fix challenge SHALL consist of a correct solution whose whole test suite passes, and a set of bugs. Each bug MUST carry a change to the solution, a ticket written as a user-visible symptom, a category, a fix explanation, and the names of the tests it breaks.

#### Scenario: Ticket does not reveal the location
- **WHEN** a bug's ticket is read
- **THEN** it describes behaviour a user would observe and names no file, function or line

### Requirement: Starting repo is the solution with bugs applied
The starting repository for an attempt SHALL be the solution with the challenge's bugs applied, and the task shown to the candidate SHALL list one ticket per applied bug.

#### Scenario: Six tickets
- **WHEN** an attempt on the movie watchlist challenge starts
- **THEN** the task lists six tickets and the starting repository fails exactly the tests those six bugs declare

### Requirement: Answers are never exposed to the candidate
The solution, the bug changes, the fix explanations and the bug-to-test mapping MUST NOT appear in the attempt workspace or in any response sent to the browser during an attempt.

#### Scenario: Workspace has no answers
- **WHEN** the files of a new attempt workspace are listed
- **THEN** none of them contains the solution, a bug definition or a fix explanation

#### Scenario: Challenge listing has no answers
- **WHEN** the list of challenges or the task for an attempt is requested
- **THEN** the response contains tickets only, with no file locations, fixes or test names tied to a bug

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

### Requirement: Realistic size and decoys
A bug-fix challenge SHALL be a layered multi-file service, and its test suite SHALL include tests that pass from the start in addition to the tests broken by bugs.

#### Scenario: Passing tests exist at the start
- **WHEN** tests are run on a new attempt of the movie watchlist challenge
- **THEN** at least ten tests pass and exactly six fail

### Requirement: Protected files
A challenge SHALL declare which of its files are protected: its test files and the configuration that decides which tests run and how.

#### Scenario: Declared for the movie watchlist challenge
- **WHEN** the movie watchlist challenge's definition is read
- **THEN** its test folder, test runner configuration and package manifest are declared as protected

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
