# Spec Delta

## MODIFIED Requirements

### Requirement: Baseline
Each attempt SHALL keep a copy of its starting repository, the baseline, for the life of the attempt. The candidate MUST NOT be able to change it. In a staged round the system adds a stage's own files to it when that stage unlocks; nothing else ever changes it.

#### Scenario: Baseline survives edits
- **WHEN** the candidate edits and deletes files in the workspace
- **THEN** the baseline still holds every file as it was when the attempt started

#### Scenario: Not writable by the candidate
- **WHEN** a command in the attempt's terminal or a file API request tries to change the baseline
- **THEN** nothing in the baseline changes

#### Scenario: Stage unlocked
- **WHEN** stage 2 unlocks
- **THEN** the baseline gains stage 2's text and test file, every other file in it is unchanged, and those files do not count as the candidate's changes
