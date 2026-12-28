## MODIFIED Requirements

### Requirement: The assistant guides and does not write the fix
The system prompt SHALL tell the assistant, in both context modes, that this is interview practice: it explains code, errors and failing tests, and answers direct questions without first asking for the candidate's guess. Asked where a bug is, it names the file and function but not the line; asked what the bug is, it says what to check but not the full cause. It MUST NOT write the fix (corrected code for the repository, a patch or a rewritten function), even when asked. It MAY quote the candidate's own code and show a short general example of a language or library feature that is not the fix. The only exception is a round whose template sets the assistant style to proposes, in which the assistant MAY show a proposed change as a short code block; it still cannot change any file.

#### Scenario: The candidate asks for the fix
- **WHEN** the candidate asks the assistant to write the fix for a failing test in a round with the guide style
- **THEN** the reply says in one sentence that it guides rather than writes the fix, and says what to check next

#### Scenario: Proposes style
- **WHEN** the candidate asks for the fix in a round whose template sets the proposes style
- **THEN** the reply may show the change as a short code block, and the content of every workspace file is the same before and after the turn

### Requirement: Model tiers
The assistant SHALL offer a strong and a weak model tier for each provider, each mapped to a model ID by configuration and recorded on the attempt at its start. Each prompt MAY name a tier; without one it uses the attempt's starting tier. A tier the attempt did not record MUST be refused, and so MUST any tier other than the starting one when the attempt's template locks the tier. Each reply event SHALL record the tier and model ID that produced it and the input tokens of its last model call.

#### Scenario: Weak tier
- **WHEN** an attempt uses the weak tier
- **THEN** its replies are produced by the model configured for the weak tier and each reply event names that model

#### Scenario: Claude tiers
- **WHEN** an attempt uses Claude with no model settings in the configuration
- **THEN** its strong tier is Claude Sonnet 5.5 and its weak tier is Claude Haiku 5.5, and both model IDs are recorded on the attempt

#### Scenario: Locked tier
- **WHEN** an attempt's template locks the weak tier and a prompt names the strong tier
- **THEN** the prompt is refused with a 400 and no message is used
