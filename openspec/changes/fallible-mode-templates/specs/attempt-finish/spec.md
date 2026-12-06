## ADDED Requirements

### Requirement: Time running out finishes the attempt
When a timed attempt reaches its deadline, the server SHALL finish it by itself, whether or not the page is open, in the same way as Finish: freeze it, close its terminals, remove its sandbox, run the final scored run and offer the explain step. From the deadline, saves, test runs, terminal input and prompts MUST be refused with the reason that time is up. The finish event SHALL say whether the candidate or the deadline triggered it, and the report SHALL say when time ran out.

#### Scenario: Page closed at the deadline
- **WHEN** a timed attempt reaches its deadline with no browser open
- **THEN** the attempt is finishing, its final run is recorded, and the next page load shows the explain step

#### Scenario: Save after the deadline
- **WHEN** a file save arrives after the deadline but before the finish has started
- **THEN** it is refused with the reason that time is up and the workspace is unchanged

#### Scenario: Test run in progress
- **WHEN** the deadline passes while a test run is in progress
- **THEN** that run completes and is recorded, and the attempt is finished right after it

#### Scenario: Reply streaming
- **WHEN** the deadline passes while the assistant is replying
- **THEN** the reply stops with a note that time ran out and its reply event records the end reason time-up

#### Scenario: Server restarted after the deadline
- **WHEN** the server was not running at an attempt's deadline and is started later
- **THEN** that attempt is finished once, when the server starts or on the first request for it

#### Scenario: Recorded trigger
- **WHEN** an attempt is finished because time ran out
- **THEN** its finish event records the time-up trigger and its report says the round ended when time ran out

#### Scenario: Untimed rounds
- **WHEN** an attempt uses free practice or was started without a template
- **THEN** it is never finished by the server
