# Spec Delta

## Purpose

Limits that keep one person, or many at once, from using up what the service can give for free, and that say clearly what is going on when one is reached.

## ADDED Requirements

### Requirement: Limits per person
A person SHALL be able to have one open round at a time and to start two rounds a day by default. All limits SHALL be settings the owner can change. A round that did not start SHALL NOT count.

#### Scenario: Third round of a day
- **WHEN** a person who started two rounds today starts another one
- **THEN** it is refused, and the page says how many rounds a day are possible, when the next one is, and, when the owner has set an address, whom to write to for more

#### Scenario: Second open round
- **WHEN** a person with an open round starts another one
- **THEN** it is refused, and the page offers to continue or end the open one

#### Scenario: Failed start
- **WHEN** a round does not start because the sandbox service does not answer
- **THEN** the person can still start two rounds that day

### Requirement: The owner has no limits
The owner SHALL be able to name GitHub accounts, by number, that can always start a round and whose rounds have no limit of sandbox time. What they use SHALL still be counted for everybody together. Nobody else's limits SHALL change.

#### Scenario: Owner plays all day
- **WHEN** a named account has open rounds, has started more than two today, and the shared hours are used up
- **THEN** it can start another round, and the start screen names no limit for it

#### Scenario: Somebody else
- **WHEN** a person who is not named starts a third round on the same day
- **THEN** it is refused as before

### Requirement: Limit per round
A round SHALL be able to use three hours of sandbox time by default. Paused time does not count. When the time is used up, the round SHALL stay possible to finish, and its report SHALL be made.

#### Scenario: Endless practice round
- **WHEN** a round without a time limit has used its three hours
- **THEN** the terminal and new test runs stop with a message, and the person can finish the round and gets the report

### Requirement: Limit for everybody together
All sandboxes SHALL together use no more than a set number of hours a day. When it is reached, new rounds SHALL be refused, and rounds that are open SHALL go on. The limit SHALL hold after a restart of the server.

#### Scenario: Day is used up
- **WHEN** the shared hours of the day are used up and a person starts a round
- **THEN** it is refused, and the page says when it is possible again

#### Scenario: Round in progress
- **WHEN** the shared hours are used up while a round is open
- **THEN** that round can be played to its end and is scored

### Requirement: Last day for new rounds
All rounds SHALL run on the service's own sandbox account, and the page SHALL NOT ask a person for a sandbox key. The owner SHALL be able to set the last day on which rounds can start. The start screen SHALL say it two weeks before, and after that day SHALL say that no new rounds can start for now. Rounds that are open SHALL go on.

#### Scenario: After the day
- **WHEN** a person opens the start screen after that day
- **THEN** it says that no new rounds can start for now, and their earlier reports and replays still open

### Requirement: Stored data is limited
Each round SHALL have a limit for what is stored of it. When it is reached, saving files in the round SHALL still work, and the page and the report SHALL say that later versions are missing from the replay.

#### Scenario: Saving large files again and again
- **WHEN** a program saves changing files of 1 MB until the limit is reached
- **THEN** the database grows by no more than the limit, the round can be finished, and its score is right

### Requirement: Too many requests
Requests SHALL be limited per person, and per network address for people who are not signed in. Normal play SHALL never reach the limit. Network addresses MUST NOT be stored for this.

#### Scenario: Flood
- **WHEN** one person sends many hundred requests in a minute
- **THEN** the later ones are refused with the time to wait, and another person's round is not slower than before by more than a second

#### Scenario: Busy round
- **WHEN** a person types, saves, runs tests and talks to the assistant without a pause in two windows
- **THEN** no request is refused

### Requirement: Limits cannot be passed by starting at the same moment
Limits SHALL hold when several requests arrive at once.

#### Scenario: Ten starts at once
- **WHEN** a person sends ten requests to start a round at the same moment
- **THEN** one round is started and nine are refused
