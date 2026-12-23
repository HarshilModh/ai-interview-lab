# Spec Delta

## ADDED Requirements

### Requirement: Event booking challenge
The system SHALL offer an event booking bug-fix challenge in Python with Django, whose pool holds at least ten bugs, at least three of which need a rule traced through more than one layer, and whose attempts get six bugs.

#### Scenario: Listed with the others
- **WHEN** the list of challenges is requested
- **THEN** the event booking challenge appears with its title, its Django stack, a bug count of six and a pool size of at least ten

#### Scenario: A new attempt
- **WHEN** tests are run on a new attempt of the event booking challenge
- **THEN** exactly six tests fail and at least ten pass

#### Scenario: Verified like the others
- **WHEN** verification is run on the event booking challenge
- **THEN** it reports success for each check

#### Scenario: Results do not depend on the date
- **WHEN** the event booking tests are run on any day
- **THEN** the same tests pass and fail

### Requirement: Protected files of a Python challenge
A Python challenge SHALL protect its tests, every test configuration file the test runner would read, its package list and its project settings, including ones the candidate adds that did not exist at the start.

#### Scenario: Added test configuration
- **WHEN** the candidate adds a test configuration file that skips tests, then runs the tests
- **THEN** the scored run does not include it, and the result names it as not used

#### Scenario: Edited settings
- **WHEN** the candidate changes the project settings and runs the tests
- **THEN** the scored run uses the original settings
