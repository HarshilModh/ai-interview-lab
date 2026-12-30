## MODIFIED Requirements

### Requirement: Signals
The system SHALL compute a fixed set of measurements from the attempt's session log, final workspace and test results, including: whether and when tests were first run relative to the first change, the number of bugs newly fixed by each run, saves between runs, regressions introduced and whether they remained, changed lines compared with the minimal fix, files changed that no fix needed, protected files changed, time to each fix, the longest gap without activity, each prompt classed as specific or not and as broad or not, each paste of assistant code classed as checked or not, the minutes from each reply to the paste that used it, and, for each trackable planted flaw, whether it was applied, caught or shipped and whether tests were run after it was applied.

#### Scenario: Tests run before the first change
- **WHEN** the log shows a test run before any save or changed file
- **THEN** the signals record that tests were run first

#### Scenario: Fix time per bug
- **WHEN** a bug's tests first pass in the third run, twelve minutes after the start
- **THEN** the signals record that bug as fixed at twelve minutes

#### Scenario: Edits made in the terminal count
- **WHEN** a fix was made from the terminal without a save in the editor
- **THEN** the changed-line and changed-file signals include it

#### Scenario: Specific prompt
- **WHEN** a prompt names a file such as `src/routes/watchlist.ts`, a test name, a code identifier or quoted error text, or attaches a selection or test output
- **THEN** the signals count it as specific

#### Scenario: Broad prompt
- **WHEN** a prompt asks to fix everything, such as "fix all the bugs", and is not specific
- **THEN** the signals count it as broad

#### Scenario: Checked paste
- **WHEN** a paste matched to a reply's code block is followed by a test run before the next matched paste and before Finish
- **THEN** the signals count that paste as checked

#### Scenario: The same code pasted twice
- **WHEN** the same code from the same reply is pasted into the same file twice with no test run in between, and a test run follows
- **THEN** the signals count one paste, and count it as checked

#### Scenario: Planted flaw outcomes
- **WHEN** a round planted two trackable flaws, one reverted after a test run and one still in the final files
- **THEN** the signals record one caught and one shipped flaw, each with whether tests were run after it was applied

### Requirement: Scorecard from published rules
Each scored area SHALL receive a score from 1 to 4 determined only by fixed thresholds over the signals, and the report SHALL show, for each area, the rule that applied, the measurements that decided it, and the rules version.

#### Scenario: Rule and evidence shown
- **WHEN** an area is scored 2
- **THEN** the report states the threshold that produced 2 and the measured values

#### Scenario: Areas scored in this version
- **WHEN** a report is produced for a round with an assistant in which the candidate sent prompts and pasted assistant code
- **THEN** reproducing before fixing, task breakdown, testing discipline, code quality, time management, prompt quality and checking the AI each have a score, and the report says rules version 3

#### Scenario: Prompt quality
- **WHEN** at least three quarters of the prompts are specific and none is broad
- **THEN** prompt quality is 4; with at least half specific and at most one broad it is 3; with at least a quarter specific it is 2; otherwise it is 1

#### Scenario: Checking the AI
- **WHEN** a round planted no flaw and every paste of assistant code was checked by a test run
- **THEN** checking the AI is 4; with at least two thirds checked it is 3; with at least one third checked it is 2; otherwise it is 1, exactly as in rules version 2

#### Scenario: Shipped flaw after a test run
- **WHEN** every paste was checked but a planted flaw is still in the final files and tests were run after it was applied
- **THEN** checking the AI is at most 2

#### Scenario: Shipped flaw never tested
- **WHEN** a planted flaw is still in the final files and no test run followed it
- **THEN** checking the AI is 1

#### Scenario: Caught flaw
- **WHEN** a planted flaw was applied and later removed
- **THEN** it does not lower checking the AI

#### Scenario: Flaws applied by typing
- **WHEN** the candidate pasted nothing but typed one planted flaw in and removed it again
- **THEN** checking the AI is scored 4 from the flaw outcomes alone

### Requirement: Areas that cannot be scored are marked, not guessed
Areas that depend on something the attempt or this version does not have SHALL be shown as not scored with the reason, and MUST NOT affect the band: prompt quality and checking the AI when the round had no assistant, prompt quality when the candidate sent no prompt, checking the AI when no paste matched assistant code and no planted flaw was applied, time management when the round had no time limit, and explanations until they can be judged. A planted flaw that is not trackable MUST NOT affect any score.

#### Scenario: No assistant
- **WHEN** a report is produced for a round without an assistant
- **THEN** prompt quality and checking the AI are shown as not applicable

#### Scenario: Assistant used before its rules exist
- **WHEN** the report of an attempt that ended under rules version 1 is opened
- **THEN** it is the saved report, unchanged: prompt quality and checking the AI are shown as not scored with the version 1 reason, and its band is not recomputed

#### Scenario: Report saved under rules version 2
- **WHEN** the report of an attempt that ended under rules version 2 is opened
- **THEN** it is the saved report, unchanged, and its band is not recomputed

#### Scenario: Assistant never asked
- **WHEN** a report is produced for a round with an assistant in which no prompt was sent
- **THEN** prompt quality and checking the AI are shown as not scored, with the reason, and the band is decided by the other areas only

#### Scenario: Assistant code never pasted
- **WHEN** the candidate sent prompts, no paste matched a reply's code block and no planted flaw was applied
- **THEN** prompt quality is scored and checking the AI is shown as not scored, with the reason, and the evidence says how many flaws were planted and not applied

#### Scenario: No time limit
- **WHEN** a report is produced for a free practice round
- **THEN** time management is shown as not scored with the reason that the round had no time limit

#### Scenario: Untrackable flaw
- **WHEN** the only planted flaw could not be tracked
- **THEN** it is listed with the reason and no score changes

#### Scenario: Explanations recorded
- **WHEN** the candidate gave explanations
- **THEN** the report shows them beside each bug's fix and marks the area as not yet graded

## ADDED Requirements

### Requirement: The report lists planted flaws
For a round with a fallible template the report SHALL list each planted flaw with its minute, kind, what was wrong, outcome, how it was applied and whether tests followed, and the counts of prompts drawn, flaws planted, not trackable and drawn with none recorded. It SHALL say the server cannot check that a planted change was really wrong. The section MUST be absent for other rounds and available only after the attempt has ended.

#### Scenario: Fallible round
- **WHEN** the report of an ended untrusted-assistant round is produced
- **THEN** it lists each planted flaw with its outcome and the counts

#### Scenario: Other round
- **WHEN** the report of an open-assistant round is produced
- **THEN** it has no planted-flaw section

### Requirement: Report names the template
The report SHALL name the round template, or say that the round used none, and for an ended attempt say whether the assistant could be wrong in that round.

#### Scenario: Template named
- **WHEN** a report is produced for a limited-assistant round
- **THEN** it names that template and says the assistant was not made to give wrong answers

### Requirement: Suggestion for a shipped flaw
When a planted flaw was shipped and Checking the AI is among the lowest areas, a suggestion SHALL cite the flaw's kind and tell the candidate to compare the assistant's change with the ticket and to run the tests before moving on.

#### Scenario: Shipped flaw
- **WHEN** a reversed comparison planted by the assistant was kept
- **THEN** a suggestion names a reversed comparison and says to compare and run the tests
