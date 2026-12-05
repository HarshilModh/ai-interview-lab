# scorecard Specification

## Purpose

Turns a finished attempt's session log, final diff and test results into repeatable feedback on how the candidate worked: a scorecard with its evidence, a readiness band, and a report.

## Requirements

### Requirement: Signals
The system SHALL compute a fixed set of measurements from the attempt's session log, final workspace and test results, including: whether and when tests were first run relative to the first change, the number of bugs newly fixed by each run, saves between runs, regressions introduced and whether they remained, changed lines compared with the minimal fix, files changed that no fix needed, protected files changed, time to each fix, and the longest gap without activity.

#### Scenario: Tests run before the first change
- **WHEN** the log shows a test run before any save or changed file
- **THEN** the signals record that tests were run first

#### Scenario: Fix time per bug
- **WHEN** a bug's tests first pass in the third run, twelve minutes after the start
- **THEN** the signals record that bug as fixed at twelve minutes

#### Scenario: Edits made in the terminal count
- **WHEN** a fix was made from the terminal without a save in the editor
- **THEN** the changed-line and changed-file signals include it

### Requirement: Scorecard from published rules
Each scored area SHALL receive a score from 1 to 4 determined only by fixed thresholds over the signals, and the report SHALL show, for each area, the rule that applied and the measurements that decided it.

#### Scenario: Rule and evidence shown
- **WHEN** an area is scored 2
- **THEN** the report states the threshold that produced 2 and the measured values

#### Scenario: Areas scored in this version
- **WHEN** a report is produced
- **THEN** reproducing before fixing, task breakdown, testing discipline, code quality and time management each have a score

### Requirement: Repeatable
The same session log, final workspace and results MUST always produce the same signals, scores, band and suggestions.

#### Scenario: Generated twice
- **WHEN** the report for an ended attempt is generated twice
- **THEN** the two results are identical apart from the generation time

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

### Requirement: Incomplete logs are handled honestly
When the log does not cover the whole attempt, the affected areas SHALL be shown as not scored with the reason.

#### Scenario: Attempt upgraded from an earlier layout
- **WHEN** an attempt's log begins partway through the attempt
- **THEN** areas that need the early history are not scored and the report says why

### Requirement: Readiness band
The report SHALL place the attempt in one of three bands (on track, borderline, needs work) by a published rule over the final score and the scored areas, and MUST NOT state or imply a hiring decision.

#### Scenario: Strong attempt
- **WHEN** at least two thirds of the bugs are fixed and the scored areas average 3 or more
- **THEN** the band is on track

#### Scenario: Weak attempt
- **WHEN** at most one third of the bugs are fixed
- **THEN** the band is needs work

### Requirement: Bugs found and missed
The report SHALL list every ticket as fixed or missed, and for each one show where the bug was, what kind it was and the intended fix.

#### Scenario: Missed bug
- **WHEN** a ticket's test still fails at the end
- **THEN** the report marks it missed and shows the file and the fix

### Requirement: Suggestions
The report SHALL give up to three suggestions, chosen by rule from the lowest-scoring areas and tied to the measurements that triggered them.

#### Scenario: Low testing discipline
- **WHEN** testing discipline is the lowest area because many saves happened between runs
- **THEN** a suggestion about running tests after each change appears and cites the measured number

### Requirement: Report storage and access
The report SHALL be saved with the attempt in a machine-readable and a readable form, and SHALL be available to the browser only once the attempt has ended.

#### Scenario: Files written
- **WHEN** an attempt ends
- **THEN** both report files exist in the attempt's session data

#### Scenario: Not before the end
- **WHEN** the report is requested for an attempt that has not ended
- **THEN** the request is refused and no answers are returned

### Requirement: Report names the assistant
The report SHALL state whether the round had an assistant and, if it did, the provider, model ID, context mode, message budget (or that there was no limit), messages used and tokens used, and, when more than one model answered, each model with the number of replies it gave. It MUST NOT contain any credential.

#### Scenario: Round with an assistant
- **WHEN** a report is produced for a round that used the weak tier in current-file mode
- **THEN** the report names the provider, that model ID, current-file mode, the budget, the messages used and the tokens used

#### Scenario: Same report every time
- **WHEN** the report of a round with an assistant is generated twice from the stored data
- **THEN** the assistant details are identical in both
