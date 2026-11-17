# Spec Delta

## ADDED Requirements

### Requirement: Finishing state
An attempt SHALL have a state between active and ended in which it is frozen and waiting for the candidate's explanations, and its status SHALL report that state.

#### Scenario: Status while finishing
- **WHEN** the status of an attempt in the explain step is requested
- **THEN** it reports that the attempt is finishing, with its final score

#### Scenario: Files stay readable
- **WHEN** a file is read while the attempt is finishing or ended
- **THEN** its content is returned
