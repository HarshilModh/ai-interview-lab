# Spec Delta

## MODIFIED Requirements

### Requirement: Challenge listing
The system SHALL list the available challenges with each one's ID, title, a one-line summary of what the service does, stack, mode, the number of bugs an attempt gets and the number of bugs in its pool.

#### Scenario: Listing challenges
- **WHEN** the list of challenges is requested
- **THEN** the movie watchlist, issue tracker, loan service and community board challenges each appear with a title, summary, stack, mode, a bug count of six and their pool size

#### Scenario: Listing has no bug details
- **WHEN** the list of challenges is requested
- **THEN** it contains counts only, with no bug IDs, tickets or test names

### Requirement: Realistic size and decoys
A bug-fix challenge SHALL be a layered multi-file service, and its test suite SHALL include tests that pass from the start in addition to the tests broken by bugs.

#### Scenario: Passing tests exist at the start
- **WHEN** tests are run on a new attempt of any bug-fix challenge
- **THEN** at least ten tests pass and exactly six fail

### Requirement: Protected files
A challenge SHALL declare which of its files are protected: its test files and the configuration that decides which tests run and how.

#### Scenario: Declared for the movie watchlist challenge
- **WHEN** the movie watchlist challenge's definition is read
- **THEN** its test folder, test runner configuration and package manifest are declared as protected

#### Scenario: Declared for every challenge
- **WHEN** any challenge's definition is read
- **THEN** its test folder, test runner configuration and package manifest are declared as protected

### Requirement: Nominal time limit
A challenge SHALL declare a nominal time limit in minutes.

#### Scenario: Declared
- **WHEN** any bug-fix challenge's definition is read
- **THEN** it declares a time limit of 60 minutes

## ADDED Requirements

### Requirement: Bugs pass the type check
A challenge MAY declare a type-check command. For such a challenge, the verification command SHALL fail with a clear message unless the solution, and each bug applied alone to it, pass the type check, so that no bug can be found from a compiler error.

#### Scenario: A bug leaves a type error
- **WHEN** a challenge declares a type check and one of its bugs, applied alone, makes the type check fail
- **THEN** verification fails, names the bug and shows the type checker's message

#### Scenario: No type check declared
- **WHEN** a challenge declares no type check
- **THEN** verification skips this check for it

### Requirement: Express challenge set
The catalog SHALL include, besides the movie watchlist, three original bug-fix challenges on the same stack: an issue tracker, a loan service and a community board with password reset and moderation. Each SHALL draw six bugs per attempt from a pool of ten.

#### Scenario: Three more challenges
- **WHEN** the challenge definitions are read
- **THEN** the issue tracker, loan service and community board challenges each declare six bugs per attempt and a pool of ten bugs

#### Scenario: Original content
- **WHEN** any of the new challenges' code, tickets or tests is read
- **THEN** it names no company and reproduces no real assessment task

### Requirement: Mix of small and deeper bugs
Each new challenge's pool SHALL include at least three deeper bugs, each one of: a query that returns the wrong rows, a missing permission check, a wrong state transition, or a time or rounding error. The rest SHALL be small slips such as a wrong status code, an off-by-one, or a missing validation.

#### Scenario: Deeper bugs present
- **WHEN** a new challenge's bug categories are read
- **THEN** at least three of its ten bugs have a deeper category from that list

#### Scenario: Deeper bug still has one test
- **WHEN** a deeper bug is applied alone to the solution
- **THEN** exactly one test fails, and its ticket describes what a user sees, not where the cause is

### Requirement: Time is set by tests, not waited for
A challenge whose behaviour depends on the current time SHALL read the time from a source the tests can set, so that no test waits for real time to pass or depends on when it runs.

#### Scenario: Token expiry
- **WHEN** the community board's tests check that a password reset token stops working after it expires
- **THEN** they move the time forward and the test finishes without waiting

#### Scenario: Same result any day
- **WHEN** a challenge's tests are run at two different real times
- **THEN** they give the same results
