# Spec Delta

## Purpose

The "My rounds" page of hosted mode, where people find the rounds of their account again from any computer.

## ADDED Requirements

### Requirement: List of my rounds
In hosted mode a signed-in person SHALL be able to open a list of all rounds of their account, newest first. Each entry shows the challenge, its tech stack, when it was started, the round template if there was one, and whether it is open, waiting for explanations, finished or abandoned. Finished rounds also show their score.

#### Scenario: Rounds of this account
- **WHEN** a person opens the list
- **THEN** every round they started is in it and no round of anyone else

#### Scenario: Another computer
- **WHEN** a person signs in on a second computer and opens the list
- **THEN** the rounds played on the first one are in it

#### Scenario: No rounds yet
- **WHEN** a new account opens the list
- **THEN** it says that there are no rounds yet and offers to start one

#### Scenario: Many rounds
- **WHEN** an account has more rounds than fit in one part of the list
- **THEN** the newest are shown first and the older ones can be asked for

### Requirement: From the list to a round
An entry SHALL lead to its round: an open round continues, and a finished or abandoned one shows its report, with the replay reachable from there.

#### Scenario: Continue
- **WHEN** a person opens an unfinished round from the list on a second computer
- **THEN** the files, the time left and the conversation with the assistant are as they were left

#### Scenario: Report
- **WHEN** a person opens a finished round from the list
- **THEN** its report is shown

### Requirement: The list gives nothing away
The list MUST NOT contain anything about a round that its own page does not show at that moment: no bugs, no names of hidden tests, no locked stage, and no rate of planted mistakes.

#### Scenario: Open round
- **WHEN** the list is asked for while a round is open
- **THEN** the answer names no bug, no target test and no locked stage of that round

### Requirement: Challenges that changed
A round whose challenge no longer exists or was changed SHALL stay in the list with what is known about it.

#### Scenario: Challenge removed
- **WHEN** a finished round's challenge is no longer offered
- **THEN** the round is still listed with its title, date and score
