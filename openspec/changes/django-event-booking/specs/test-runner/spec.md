# Spec Delta

## MODIFIED Requirements

### Requirement: Runs that cannot be scored
If the test command produces no usable results, for example because the code does not compile, the system SHALL report the run as errored, show the output, and leave the previous score unchanged.

#### Scenario: Syntax error
- **WHEN** a source file has a syntax error and tests are run
- **THEN** the run is reported as errored with the compiler output, and the score shown is the last valid one

#### Scenario: Python project that cannot be loaded
- **WHEN** a Django challenge's source has a syntax or import error and tests are run
- **THEN** the run is reported as errored with the error's traceback, and the score shown is the last valid one

#### Scenario: Test file that cannot be imported
- **WHEN** a test file of a Python challenge fails to import
- **THEN** the run is reported as errored and names that file

## ADDED Requirements

### Requirement: Cached and compiled files are not used
A scored run MUST take no compiled, cached or tool-generated file from the workspace.

#### Scenario: Planted compiled file
- **WHEN** the workspace holds a compiled file that differs from its source and tests are run
- **THEN** the results reflect the source
