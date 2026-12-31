# Spec Delta

## Purpose

Where hosted mode keeps accounts and rounds, and that a round survives the loss of the server's own disk or a database that is briefly away.

## ADDED Requirements

### Requirement: Rounds are kept in the database
In hosted mode the record of a round, its log, the saved versions of its files, its starting files, test results, report and narrative SHALL be kept in the database. A round SHALL only start when it could be stored there.

#### Scenario: Same report
- **WHEN** the same log and files are scored in local and in hosted mode
- **THEN** the reports are the same apart from the round's name and the time they were written

#### Scenario: Round cannot be stored
- **WHEN** the database refuses a new round
- **THEN** the person is told that it could not be started, and no sandbox is left running

### Requirement: The server's disk may be lost
The files of hosted rounds on the server's disk SHALL be only a working copy. When they are missing, they are made again from what the database and the sandbox hold.

#### Scenario: Finished round
- **WHEN** the working copy of a finished round is gone
- **THEN** its report, replay and files can still be opened

#### Scenario: Open round
- **WHEN** the working copy of an open round is gone and its sandbox still exists
- **THEN** the round continues with the files the sandbox holds, including edits made in the terminal

#### Scenario: Open round without its sandbox
- **WHEN** both the working copy and the sandbox of an open round are gone
- **THEN** the round continues with the last saved versions of its files, and the page says that later changes made in the terminal are lost

#### Scenario: Changed challenge
- **WHEN** the challenge of a finished round was changed after the round
- **THEN** the replay still shows the starting files that round was played with

### Requirement: The database is briefly away
When the database does not answer, an action that depends on it SHALL fail with a message that it can be tried again, and SHALL NOT be reported as done. A save of a file SHALL NOT be lost because its log entry could not be written at once.

#### Scenario: Short interruption
- **WHEN** the database does not answer for a few seconds while the candidate saves a file
- **THEN** the save succeeds and its log entry is stored, in the right order, when the database answers again

#### Scenario: Longer interruption
- **WHEN** the database stays away and the candidate asks for a test run
- **THEN** the page says that the service cannot be reached and to try again, and it shows no address or name of the database

### Requirement: Clear start
Hosted mode SHALL NOT start when a setting it needs for the database or for signing in is missing, or when the database was not prepared for this version. The message names what is missing and what to do, and never shows a secret.

#### Scenario: Missing setting
- **WHEN** hosted mode is started without the address of the database
- **THEN** it stops with the name of the missing setting and where it is described

#### Scenario: Database not prepared
- **WHEN** the database has an older structure than this version needs
- **THEN** it stops and names the command that prepares it, and nothing in the database is changed

### Requirement: An idle service rests
When nobody uses hosted mode, the server SHALL NOT keep the database awake.

#### Scenario: No use
- **WHEN** no page is open and no round is due to end
- **THEN** the server sends nothing to the database
