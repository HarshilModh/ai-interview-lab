# Spec Delta

## ADDED Requirements

### Requirement: Stage-unlock events
When a stage unlocks, the system SHALL record an event with the stage's number and title, the test run that unlocked it and the paths of the files added. The event MUST NOT describe any later stage.

#### Scenario: Stage 2 unlocked
- **WHEN** a run passes stage 1
- **THEN** the log has that run's event followed by a stage-unlock event for stage 2 that names the run and stage 2's files

#### Scenario: Stage 1
- **WHEN** a staged attempt starts
- **THEN** its start event records the number of stages, and no stage-unlock event is written for stage 1
