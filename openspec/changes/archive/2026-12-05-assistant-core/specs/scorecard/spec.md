# Spec Delta

## MODIFIED Requirements

### Requirement: Areas that cannot be scored are marked, not guessed
Areas that depend on something this version does not have SHALL be shown as not scored with the reason, and MUST NOT affect the band: prompt quality and checking the AI when the round had no assistant, prompt quality and checking the AI when the round had an assistant but their rules are not published yet, and explanations until they can be judged.

#### Scenario: No assistant
- **WHEN** a report is produced for a round without an assistant
- **THEN** prompt quality and checking the AI are shown as not applicable

#### Scenario: Assistant used before its rules exist
- **WHEN** a report is produced for a round with an assistant
- **THEN** prompt quality and checking the AI are shown as not scored, with the reason that their rules come in a later version, and the band is decided by the other areas only

#### Scenario: Explanations recorded
- **WHEN** the candidate gave explanations
- **THEN** the report shows them beside each bug's fix and marks the area as not yet graded

## ADDED Requirements

### Requirement: Report names the assistant
The report SHALL state whether the round had an assistant and, if it did, the provider, model ID, context mode, message budget (or that there was no limit), messages used and tokens used, and, when more than one model answered, each model with the number of replies it gave. It MUST NOT contain any credential.

#### Scenario: Round with an assistant
- **WHEN** a report is produced for a round that used the weak tier in current-file mode
- **THEN** the report names the provider, that model ID, current-file mode, the budget, the messages used and the tokens used

#### Scenario: Same report every time
- **WHEN** the report of a round with an assistant is generated twice from the stored data
- **THEN** the assistant details are identical in both
