# challenge-catalog Specification

## Purpose

Defines what a practice challenge is made of (a correct solution, seeded bugs with tickets, and the tests each bug breaks) and guarantees that each challenge behaves as it claims.

## Requirements

### Requirement: Challenge listing
The system SHALL list the available challenges with each one's ID, title, stack, mode, the number of bugs an attempt gets and the number of bugs in its pool.

#### Scenario: Listing challenges
- **WHEN** the list of challenges is requested
- **THEN** the movie watchlist challenge appears with its title, stack, mode, a bug count of six and a pool size between 18 and 20

#### Scenario: Listing has no bug details
- **WHEN** the list of challenges is requested
- **THEN** it contains counts only, with no bug IDs, tickets or test names

### Requirement: Challenge definition
A bug-fix challenge SHALL consist of a correct solution whose whole test suite passes, a pool of bugs, and the number of bugs each attempt gets. Each bug MUST carry a change to the solution, a ticket written as a user-visible symptom, a category, a fix explanation, and the name of the one test it breaks (so a score out of N matches N tickets), and MAY name other bugs it must never be combined with.

#### Scenario: Ticket does not reveal the location
- **WHEN** a bug's ticket is read
- **THEN** it describes behaviour a user would observe and names no file, function or line

#### Scenario: Pool larger than a draw
- **WHEN** the movie watchlist challenge's definition is read
- **THEN** it declares that an attempt gets six bugs, and its pool holds between 18 and 20 bugs

### Requirement: Starting repo is the solution with bugs applied
The starting repository for an attempt SHALL be the solution with the attempt's drawn bugs applied, and the task shown to the candidate SHALL list one ticket per drawn bug, in the order they were drawn.

#### Scenario: Six tickets
- **WHEN** an attempt on the movie watchlist challenge starts
- **THEN** the task lists six tickets and the starting repository fails exactly the tests those six bugs declare

#### Scenario: Different draws
- **WHEN** two attempts on the movie watchlist challenge are started with different seeds that draw different bugs
- **THEN** their ticket lists differ

### Requirement: Answers are never exposed to the candidate
The solution, the bug changes, the fix explanations and the bug-to-test mapping MUST NOT appear in the attempt workspace or in any response sent to the browser during an attempt.

#### Scenario: Workspace has no answers
- **WHEN** the files of a new attempt workspace are listed
- **THEN** none of them contains the solution, a bug definition or a fix explanation

#### Scenario: Challenge listing has no answers
- **WHEN** the list of challenges or the task for an attempt is requested
- **THEN** the response contains tickets only, with no file locations, fixes or test names tied to a bug

### Requirement: Challenge verification
The system SHALL provide a verification command that fails with a clear message unless, for every challenge: every bug declares exactly one test; the solution passes all tests; every declared test exists; each bug applied alone fails exactly the tests it declares; every pair of bugs that may be drawn together fails exactly the union of their declared tests; random full draws fail exactly the union of their bugs' tests, and reverting any one bug of a draw makes exactly its tests pass; every pool bug can be drawn; the pool list matches the bug folders; every test file is covered by the protected files; and no bug changes a protected file.

#### Scenario: Healthy challenge
- **WHEN** verification is run on a correctly authored challenge
- **THEN** it reports success for each check

#### Scenario: A bug breaks an undeclared test
- **WHEN** a bug causes a test to fail that it does not declare
- **THEN** verification fails and names the bug and the test

#### Scenario: A bug breaks nothing
- **WHEN** a bug's change causes no test to fail
- **THEN** verification fails and names the bug

#### Scenario: Two bugs interfere
- **WHEN** two bugs that may be drawn together fail a different set of tests together than the union of what each fails alone
- **THEN** verification fails, names both bugs and the tests that differ, and says to declare them as conflicting

#### Scenario: A draw does not revert cleanly
- **WHEN** reverting one bug of a drawn set does not make exactly that bug's tests pass
- **THEN** verification fails, naming the seed, the drawn bugs and the bug that was reverted

#### Scenario: A bug that can never be drawn
- **WHEN** a bug conflicts with so many others that no full draw can include it
- **THEN** verification fails and names the bug

#### Scenario: Pool list and folders disagree
- **WHEN** a bug folder exists that the pool does not list, or the pool lists a bug with no folder
- **THEN** verification fails and names the bug

#### Scenario: Unprotected test file
- **WHEN** a test file is not covered by the challenge's protected files
- **THEN** verification fails and names the file

#### Scenario: A bug edits a protected file
- **WHEN** a bug's change touches a protected file
- **THEN** verification fails and names the bug and the file

#### Scenario: Repeatable
- **WHEN** verification is run twice on the same challenge content
- **THEN** it checks the same random draws both times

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

### Requirement: Bug patch format
Each bug's change SHALL be a unified diff against the solution that only modifies existing, unprotected text files, and that applies cleanly to the solution on its own. The system SHALL provide an authoring command that produces this diff from an edited copy of the solution.

#### Scenario: Authoring a bug
- **WHEN** an author edits a copy of the solution and runs the authoring command for a new bug
- **THEN** the bug's change is written in the patch format and applying it to the solution reproduces the edited copy

#### Scenario: Adding or deleting a file
- **WHEN** a bug's change adds, deletes or renames a file
- **THEN** verification fails and names the bug

### Requirement: Conflicting bugs are never drawn together
Two bugs SHALL be treated as conflicting when their changes touch the same or neighbouring lines of a file, when they declare a test in common, or when either names the other as a conflict. An attempt MUST NOT be given two conflicting bugs.

#### Scenario: Neighbouring changes
- **WHEN** two bugs change lines of the same file close enough that the changes overlap
- **THEN** no attempt is given both

#### Scenario: Shared test
- **WHEN** two bugs declare the same test
- **THEN** no attempt is given both

#### Scenario: Declared conflict
- **WHEN** one bug names another as a conflict
- **THEN** no attempt is given both, whichever of the two names the other

#### Scenario: Unknown conflict name
- **WHEN** a bug names a conflict that is not in the pool
- **THEN** verification fails and names both

### Requirement: Draws are reproducible from a seed
Given the same pool, conflicts, draw size and seed, the draw SHALL always give the same bugs in the same order.

#### Scenario: Same seed twice
- **WHEN** the movie watchlist pool is drawn twice with the same seed
- **THEN** both draws give the same six bugs in the same order

#### Scenario: Many seeds
- **WHEN** the movie watchlist pool is drawn with many different seeds
- **THEN** every draw has six bugs with no two conflicting, and every bug in the pool appears in at least one draw
