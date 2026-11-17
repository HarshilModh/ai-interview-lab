# Spec Delta

## ADDED Requirements

### Requirement: Finish events
The system SHALL append an event when the candidate finishes, when explanations are submitted or skipped, when an attempt is abandoned, and when its report is produced.

#### Scenario: Finished attempt
- **WHEN** a candidate finishes and submits explanations
- **THEN** the log holds a finish event, the final test-run event, an explanation event and a report event, in that order, before the attempt-end event

#### Scenario: Explanation text is kept
- **WHEN** explanations are submitted
- **THEN** the explanation event holds each ticket's text
