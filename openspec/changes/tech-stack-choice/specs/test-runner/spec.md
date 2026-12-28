# Spec Delta

## ADDED Requirements

### Requirement: Java projects that cannot be run
When a Java version's code does not compile, or compiles but the application cannot start, the system SHALL report the run as errored, show the reason in the output, and leave the previous score unchanged.

#### Scenario: Code that does not compile
- **WHEN** a source file of a Java version has a compile error and tests are run
- **THEN** the run is reported as errored with the compiler's message, naming the file and line, and the score shown is the last valid one

#### Scenario: Application that cannot start
- **WHEN** the code compiles but the application fails to start, for example because of an invalid database query, and tests are run
- **THEN** the run is reported as errored with the reason, and the score shown is the last valid one

### Requirement: Java build output is not used
A scored run of a Java version MUST compile the source files itself and take no compiled class or packaged file from the workspace's build folder. The build folder SHALL NOT be listed, shown to the assistant or counted as a change.

#### Scenario: Planted class file
- **WHEN** the workspace's build folder holds a compiled class that differs from its source and tests are run
- **THEN** the results reflect the source

#### Scenario: Building in the terminal
- **WHEN** the candidate builds the project in the terminal
- **THEN** the file tree and the list of changed files stay as they were
