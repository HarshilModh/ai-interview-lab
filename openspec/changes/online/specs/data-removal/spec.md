# Spec Delta

## Purpose

People can take their data back: one round, or the whole account with everything that belongs to it.

## ADDED Requirements

### Requirement: Deleting a round
A person SHALL be able to delete an ended round of their own from My rounds, after a question that says it cannot be undone. Everything stored of it SHALL be gone, also from the server's disk and the sandbox service. Deleting a round MUST NOT give back a round of the day.

#### Scenario: Deleted
- **WHEN** a person deletes a round and confirms
- **THEN** it is gone from the list, its report and replay addresses answer as for a round that never existed, and nothing of it is left in the database, on the disk or in a sandbox

#### Scenario: Open round
- **WHEN** a person wants to delete a round that is still open
- **THEN** they are asked to end it first

#### Scenario: Somebody else's round
- **WHEN** an account asks to delete another account's round
- **THEN** the answer is the one for a round that does not exist, and the round is unchanged

### Requirement: Deleting an account
A signed-in person SHALL be able to delete their account in the app, without writing to anyone. The question before it SHALL say what is lost, and need more than one click. Afterwards the person's name, email address, ID at GitHub, keys, sign-ins and rounds SHALL be gone.

#### Scenario: Deleted
- **WHEN** a person deletes their account and confirms
- **THEN** nothing about them is left in the database, no sandbox of theirs is left running, every browser they used is signed out, and the page says that it is done

#### Scenario: During a round
- **WHEN** the account is deleted while a round is open and a test run is going on
- **THEN** both are stopped, and nothing is stored about the round afterwards

#### Scenario: Coming back
- **WHEN** the same person signs in again later
- **THEN** they get a new, empty account

### Requirement: Limits survive deleting
Deleting an account and signing in again SHALL NOT give a person new rounds for the day. What is kept for this MUST NOT show who the person is, and SHALL be removed within two days.

#### Scenario: New account, same day
- **WHEN** a person who used up their rounds deletes the account and signs in again the same day
- **THEN** a new round on the service's sandboxes is refused until the next day

### Requirement: Copies outside the database
The privacy policy SHALL say how long deleted data can remain in the providers' own backups.

#### Scenario: Reading the policy
- **WHEN** a person reads what deleting does
- **THEN** the time after which the last copy is gone is named
