# Spec Delta

## ADDED Requirements

### Requirement: Explanations are judged with the narrative
When a narrative is written, the model SHALL also judge each explanation the candidate gave against the reference fix of its bug, or the approach of its stage, as right, partly right or not right, with a short reason. A judgement MUST NOT change a score, the band or a suggestion, and it SHALL be shown as the model's view beside the explanation. No judgement is made without a request for the narrative.

#### Scenario: Two explanations
- **WHEN** a narrative is written for a report with two explanations
- **THEN** each explanation is shown with its verdict and reason, and the scores and band are the same as before

#### Scenario: Unusable judgement
- **WHEN** the model leaves out an explanation, names one that was not given, or answers with an unknown verdict
- **THEN** that judgement is dropped, the explanation counts as not judged, and the rest of the narrative is kept

#### Scenario: Narrative from before
- **WHEN** a narrative was saved before explanations were judged
- **THEN** it is shown unchanged, and the report says that rewriting it has them judged

### Requirement: What is sent to judge an explanation
For each explanation the request SHALL hold its text, the ticket or stage title and the reference in words, with anything shaped like a key masked. The reference of a bug or stage that was not explained MUST NOT be sent, and neither is any patch or file.

#### Scenario: One of two fixes explained
- **WHEN** the candidate explained ticket T1 and skipped T2
- **THEN** the request holds the reference of T1 and not that of T2
