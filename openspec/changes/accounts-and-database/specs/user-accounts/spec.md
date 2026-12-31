# Spec Delta

## Purpose

Who is playing in hosted mode: signing in and out, what needs an account, and keeping the rounds of different people apart.

## ADDED Requirements

### Requirement: Signing in
In hosted mode a person SHALL sign in with their GitHub account. The first sign-in creates the account. The system MUST NOT ask for or store a password. Local mode SHALL have no sign-in.

#### Scenario: First sign-in
- **WHEN** a new person signs in with GitHub
- **THEN** an account is made and the setup screen for a round is shown

#### Scenario: Sign-in cancelled
- **WHEN** the person refuses at GitHub
- **THEN** the sign-in screen is shown again with a short message, and no account is made

#### Scenario: Back to where they were
- **WHEN** a person who is not signed in opens the address of their own round and signs in
- **THEN** that round is shown

#### Scenario: Local mode
- **WHEN** the application runs in local mode
- **THEN** a round can be played without signing in, and no sign-in service is contacted

### Requirement: Same person, same account
Signing in again with the same GitHub account SHALL open the same account. An address that GitHub has not confirmed MUST NOT open or make an account.

#### Scenario: Signing in again
- **WHEN** a person who signed out signs in again with the same GitHub account
- **THEN** they see the same rounds

#### Scenario: Unconfirmed address
- **WHEN** a sign-in brings an address that is not confirmed, whether or not an account with it exists
- **THEN** the person is not signed in, no account is made or changed, and the message says to confirm the address at GitHub first

### Requirement: Hosted mode needs an account
In hosted mode every request for data or an action SHALL be refused without a valid sign-in, except those needed to show the page and to sign in. This includes opening a terminal. A new kind of request SHALL be refused until it is explicitly allowed.

#### Scenario: Not signed in
- **WHEN** challenges, a round, its files or the assistant are asked for without a sign-in
- **THEN** the request is refused, and the answer contains nothing of what was asked for

#### Scenario: Sign-in ends during a round
- **WHEN** the sign-in is no longer valid while a round is open in the page
- **THEN** the page asks the person to sign in again, and unsaved text in the editor is still there afterwards

### Requirement: Rounds are private to their account
Only the account that started a round SHALL be able to see, use or end it. For any other account the answer SHALL be the same as for a round that does not exist.

#### Scenario: Somebody else's round
- **WHEN** an account asks for the status, files, log, report, replay, narrative, assistant or terminal of another account's round
- **THEN** each request gets the answer for a round that does not exist, and the round is unchanged

### Requirement: Requests come from the application's own page
In hosted mode a request that changes something, or opens a terminal, SHALL be refused when it was sent by the page of another website, even in the browser of a signed-in person.

#### Scenario: Another website
- **WHEN** another website makes a signed-in person's browser send a request to end their round
- **THEN** the request is refused and the round goes on

### Requirement: Signing out
A signed-in person SHALL see which account they use and SHALL be able to sign out. After that, the browser can no longer reach the account's data.

#### Scenario: Signed out
- **WHEN** a person signs out and then goes back in the browser's history
- **THEN** no round of the account is shown

#### Scenario: Open round
- **WHEN** a person signs out during a timed round
- **THEN** the round is not ended by it, and it still ends at its time limit

### Requirement: Little is known about a person
The system SHALL store of a person only their name, their email address and their ID at GitHub. It SHALL ask GitHub for nothing more, and MUST NOT keep an access key to the person's account there. It MUST NOT store their IP address or which browser they use.

#### Scenario: What GitHub is asked for
- **WHEN** a person signs in with GitHub
- **THEN** GitHub's own screen lists only the email address and public details, and no access to repositories

#### Scenario: What is kept
- **WHEN** the stored account is looked at after a sign-in
- **THEN** it holds no GitHub access key, no IP address and no browser name
