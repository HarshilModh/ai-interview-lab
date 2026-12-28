# Spec Delta

## MODIFIED Requirements

### Requirement: Challenge listing
The system SHALL list the available challenges with each one's ID, title, a one-line summary of what the service does, stack and mode. A bug-fix challenge also has the number of bugs an attempt gets and the number of bugs in its pool; a staged challenge has its number of stages.

#### Scenario: Listing challenges
- **WHEN** the list of challenges is requested
- **THEN** the movie watchlist, issue tracker, loan service, community board and event booking challenges each appear with a title, summary, stack, mode, a bug count of six and their pool size

#### Scenario: Listing a staged challenge
- **WHEN** the list of challenges is requested
- **THEN** the Maze Solver appears with mode staged and five stages, and no stage title

#### Scenario: Listing has no bug details
- **WHEN** the list of challenges is requested
- **THEN** it contains counts only, with no bug IDs, tickets or test names

## ADDED Requirements

### Requirement: Staged challenge definition
A staged challenge SHALL consist of a finished solution and an ordered list of stages. Each stage MUST carry a title, a task text, its own test file, the names of its tests, an explanation of the intended approach, and the change that takes the solution back to the stage before it, so the starting repository and a reference for every stage can be built from the solution.

#### Scenario: Starting repository
- **WHEN** the starting repository of a staged challenge is built
- **THEN** it is the solution with every stage taken back, plus stage 1's text and tests

#### Scenario: Requirements are complete
- **WHEN** a stage's task text is read together with those before it
- **THEN** it states every rule its tests check, with an example, and says nothing about later stages

### Requirement: Staged challenge verification
The verification command SHALL fail with a clear message naming the stage unless, for every staged challenge: the reference for each stage passes the tests of that stage and all earlier ones; the reference before each stage gives a scored run that fails at least one of that stage's tests and no earlier test; the declared tests are exactly those that run; every stage file is protected; and no change edits a protected file.

#### Scenario: Healthy staged challenge
- **WHEN** verification is run on the Maze Solver
- **THEN** it reports success for all five stages

#### Scenario: A stage that is already passed
- **WHEN** the reference for stage 2 already passes every test of stage 3
- **THEN** verification fails and names stage 3

#### Scenario: A stage contradicts an earlier one
- **WHEN** the reference for stage 4 fails a test of stage 2
- **THEN** verification fails and names both stages and the test

#### Scenario: New tests stop the suite loading
- **WHEN** a stage's test file cannot be loaded with the code of the stage before it
- **THEN** verification fails and names the stage, because the candidate's first run would not be scored

### Requirement: Maze Solver challenge
The catalog SHALL include the Maze Solver, an original Python challenge with a 45-minute time limit and five stages in this order: correct a wrong path, find a shortest path in mazes with open areas and loops, one-way cells, keys and doors, and bombs that open walls.

#### Scenario: Any shortest path is accepted
- **WHEN** a maze has several shortest paths and the candidate's solver returns any one of them
- **THEN** the tests pass

#### Scenario: Earlier behaviour is kept
- **WHEN** the finished solution runs the tests of all five stages
- **THEN** every test passes

#### Scenario: Usable from the terminal
- **WHEN** the candidate runs the program on one of the sample mazes in the terminal
- **THEN** it prints the maze with the path marked, or says there is no path
