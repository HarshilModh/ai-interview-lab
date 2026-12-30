# Spec Delta

## ADDED Requirements

### Requirement: Versions of a problem
A problem MAY exist in several tech stacks, each a version with its own code, tests and bug changes. The listing SHALL say which problem and which stack each version is. An attempt SHALL be on one version, fixed when it starts.

#### Scenario: Listing a problem with several stacks
- **WHEN** the list of challenges is requested and a problem has more than one version
- **THEN** each version appears with the same problem and title and its own stack

#### Scenario: Starting in a stack
- **WHEN** an attempt is started on the Spring Boot version of a problem
- **THEN** the starting repository is the Spring Boot code, and nothing in it comes from another version

#### Scenario: Attempts from before
- **WHEN** an attempt started before versions existed is opened
- **THEN** it works as before, on the version it was started with

### Requirement: Versions are the same problem
The versions of a problem SHALL have the same title, summary, task text, time limit, number of bugs per attempt and pool. A bug SHALL have the same ticket and category in every version, and the test it breaks SHALL check the same behaviour. The verification command MUST fail with a clear message when they differ.

#### Scenario: Ticket changed in one version
- **WHEN** a bug's ticket differs between two versions and verification is run
- **THEN** verification fails and names the bug and both versions

#### Scenario: Bug missing from one version
- **WHEN** a bug is in the pool of one version and not of another and verification is run
- **THEN** verification fails and names the bug and the version without it

#### Scenario: Same request, same answer
- **WHEN** the same request is sent to two versions of a problem in the same state
- **THEN** both answer with the same status and the same fields

### Requirement: Every bug-fix problem in three stacks
The catalog SHALL offer the movie watchlist, issue tracker, loan service, community board and event booking problems each in Express, Django and Spring Boot.

#### Scenario: Full set
- **WHEN** the list of challenges is requested
- **THEN** each of the five problems appears in all three stacks, with a bug count of six in each

#### Scenario: A new attempt on any version
- **WHEN** tests are run on a new attempt of any version
- **THEN** exactly six tests fail and at least ten pass

#### Scenario: A version that is not finished
- **WHEN** a version's bug pool is still empty
- **THEN** it is not offered, and the problem's other versions are

### Requirement: Protected files of a Java version
A Java version SHALL protect its tests, its build file and build settings, its application settings, and every file through which the application's own folders could change how the tests run, including ones the candidate adds that did not exist at the start.

#### Scenario: Added test settings
- **WHEN** the candidate adds a test settings file to the application's resources that skips tests or hides their failures, then runs the tests
- **THEN** the scored run does not use it, and the result names it as not used

#### Scenario: Edited build file
- **WHEN** the candidate changes the build file to leave out a test and runs the tests
- **THEN** every test still runs in the scored run

#### Scenario: Application class named like a library class
- **WHEN** the candidate adds an application class with the same full name as a class of the test library
- **THEN** the scored run uses the library's class
