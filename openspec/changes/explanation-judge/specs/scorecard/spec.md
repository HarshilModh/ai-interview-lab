# Spec Delta

## ADDED Requirements

### Requirement: The Explanation area holds no score
The Explanation area SHALL have no 1 to 4 score and MUST NOT affect the band. The report SHALL show there how many explanations the model found right, partly right and not right, or why there is no judgement yet, also for reports saved earlier, without changing the saved report.

#### Scenario: Not asked for
- **WHEN** a report with explanations is opened and no narrative was written
- **THEN** the area says that writing the narrative has them judged

#### Scenario: No explanations
- **WHEN** the candidate skipped the explain step
- **THEN** the area says that no explanations were given
