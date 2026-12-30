# Spec Delta

## Purpose

Lets a candidate ask an LLM to explain their report in words, quoting the session events behind each area, without the explanation ever changing a score.

## ADDED Requirements

### Requirement: Narrative on request
The narrative SHALL be written only when the candidate asks for it from the report of an ended attempt. Finishing, abandoning and reading the report MUST NOT write a narrative or call a provider.

#### Scenario: Finishing makes no call
- **WHEN** an attempt is finished and its report is shown
- **THEN** no provider is called and the report offers to write the narrative

#### Scenario: Running attempt
- **WHEN** a narrative is requested for an attempt that has not ended
- **THEN** the request is refused and no provider is called

### Requirement: Provider choice
The narrative SHALL be written by the provider that served the round's assistant when that provider is usable, and otherwise by the default usable provider. When no provider is usable, the request MUST be refused with the reason, and the report stays as it is.

#### Scenario: No key
- **WHEN** no provider is usable and the candidate opens a report
- **THEN** the narrative button is disabled and says why, and every other part of the report is shown

#### Scenario: Round without an assistant
- **WHEN** a round had no assistant and a provider is usable
- **THEN** the narrative can be written with the default usable provider

### Requirement: What the model is given
The model SHALL be given the report's scorecard, signals, band, ticket outcomes and suggestions, and a compact form of the event log with each event's number, minute and kind. It MUST NOT be given workspace file contents, snapshots, credentials, or a fallible round's rate or cap.

#### Scenario: No file contents
- **WHEN** a narrative is requested for an attempt whose files were changed
- **THEN** the request sent to the provider holds event summaries and no workspace file content

### Requirement: Narrative content
The narrative SHALL hold a short overview and one paragraph for each scored area, each citing by number the events it relies on. It is written in plain language for the candidate and makes no hire or no-hire claim.

#### Scenario: One paragraph per scored area
- **WHEN** a narrative is written for a report with five scored areas
- **THEN** it holds an overview and five area paragraphs, one for each scored area

### Requirement: The narrative cannot change a score
The scores, band, rules and suggestions shown with a narrative SHALL always be the report's own. Writing a narrative MUST NOT change the saved report, append to the session log, or change what a regenerated report contains.

#### Scenario: Report unchanged
- **WHEN** a narrative is written and the report is then regenerated from the stored data
- **THEN** the regenerated report is identical to the one before, apart from its generation time

#### Scenario: Model states a different score
- **WHEN** the model's paragraph for an area claims a different score from the report's
- **THEN** the area still shows the report's score and rule, with the paragraph shown under them as the model's text

### Requirement: Citations are checked
Each event the narrative cites SHALL be checked against the log. A citation of an existing event SHALL show as a link that opens the replay at that event; a citation of an event that does not exist MUST show as plain text and is counted. A paragraph for an area the report does not score MUST be dropped.

#### Scenario: Real event
- **WHEN** a paragraph cites event 17, which is the first test run
- **THEN** the citation is a link and clicking it opens the replay at event 17

#### Scenario: Invented event
- **WHEN** a paragraph cites event 999 and the log has 120 events
- **THEN** the citation is shown as plain text and the narrative notes one citation could not be found

### Requirement: Narrative storage
A written narrative SHALL be saved with the attempt's hidden data in a machine-readable and a readable form, naming the provider, model, time written and tokens used. Reading the report SHALL return the saved narrative. Writing it again SHALL replace it.

#### Scenario: Survives a reload
- **WHEN** a narrative was written and the report is reloaded
- **THEN** the same narrative is shown without a new provider call

#### Scenario: Rewrite
- **WHEN** the candidate asks to rewrite a saved narrative and the call succeeds
- **THEN** the new narrative replaces the old one

#### Scenario: Rewrite fails
- **WHEN** a rewrite fails with a provider error
- **THEN** the previous narrative is kept and the error is shown

### Requirement: Narrative errors
A provider error or a reply that is not a valid narrative SHALL be reported to the candidate in words, MUST NOT leave a partial narrative saved, and MUST NOT include a credential. Only one narrative request per attempt SHALL run at a time.

#### Scenario: Invalid reply
- **WHEN** the model's reply cannot be read as a narrative
- **THEN** the candidate is told the narrative could not be written and nothing is saved

#### Scenario: Two requests
- **WHEN** a second narrative request arrives while one is running for the same attempt
- **THEN** the second is refused

### Requirement: Narrative is labelled
The report SHALL show who wrote the narrative (provider and model) and that it is the model's reading of the session, not part of the scoring.

#### Scenario: Label shown
- **WHEN** a saved narrative is shown
- **THEN** the report names the provider and model that wrote it and says the scores come from fixed rules
