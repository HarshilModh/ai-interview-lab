# Spec Delta

## ADDED Requirements

### Requirement: Java commands that run the code
In a Java attempt, a terminal command that runs the tests, starts the service or sends it a request SHALL count as running the code. A command that only compiles, or only reads the build tool's information, MUST NOT count.

#### Scenario: Tests run by hand before the first change
- **WHEN** in a Java attempt the candidate runs the tests with the build tool before changing any code
- **THEN** reproducing before fixing is scored as it would be for a run with Run tests

#### Scenario: Compiling only
- **WHEN** in a Java attempt the candidate only compiles the project before the first change
- **THEN** it does not count as a run

#### Scenario: Existing attempts
- **WHEN** the report of an attempt on a Node or Python challenge is generated again after Java support exists
- **THEN** its signals, scores and band are the same as before

### Requirement: The report names the stack
A report SHALL name the tech stack of the attempt beside the problem's title. The stack MUST NOT change any signal, score or band.

#### Scenario: New report
- **WHEN** the report of an attempt on the Django version of a problem is shown or exported
- **THEN** it names the problem and Django

#### Scenario: Report made before this change
- **WHEN** a stored report without a stack is opened
- **THEN** it is shown as before, with no stack and no error
