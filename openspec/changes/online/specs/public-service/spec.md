# Spec Delta

## Purpose

Hosted mode on a public address: what the outside can reach, who can sign up, what people are told about their data, and how the owner learns that something is wrong.

## ADDED Requirements

### Requirement: One public address
The landing page, the app and its terminal SHALL be reachable at one public address over an encrypted connection. A request without encryption SHALL be sent to the encrypted address. The server MUST NOT be reachable from the internet in any other way.

#### Scenario: A round from anywhere
- **WHEN** a person opens the address on a computer that has never run the project and signs in
- **THEN** they can play a round from start to report, terminal included

#### Scenario: Going around the address
- **WHEN** somebody connects directly to the server's own network address on any port
- **THEN** they get no connection

### Requirement: Long work survives the way to the server
A test run, an assistant reply and an open terminal SHALL NOT be cut off because nothing was sent for a while.

#### Scenario: Slow tests
- **WHEN** a test run prints nothing for 100 seconds and then finishes
- **THEN** the page shows its result

#### Scenario: Quiet terminal
- **WHEN** a terminal is open for 15 minutes without input or output
- **THEN** the next key typed reaches the same shell, without an error on the page

### Requirement: The page protects itself
The public pages SHALL tell browsers to load code only from the service's own address, not to show the pages inside another website, and to use only encrypted connections. Files of the project that are not part of the page MUST NOT be served, including bug definitions, solutions and settings.

#### Scenario: Foreign code
- **WHEN** a script from another address is added to the page
- **THEN** the browser refuses to run it, while the editor, the terminal and the replay work

#### Scenario: Looking for solutions
- **WHEN** addresses of the project's own files are requested, also with encoded or relative paths
- **THEN** none of them is answered with the file

### Requirement: Opening and closing sign-ups
The owner SHALL be able to close and open sign-ups with one setting. While they are closed, people who already have an account SHALL still be able to sign in, and others SHALL be told that the service is not open. No account is made for them.

#### Scenario: Closed
- **WHEN** sign-ups are closed and a new person signs in with GitHub
- **THEN** the page says that the service is not open to new people at the moment, and no account is stored

#### Scenario: Open
- **WHEN** sign-ups are open and a new person signs in with GitHub
- **THEN** they can start a round at once, without waiting for an approval

### Requirement: Terms and privacy
The service SHALL have terms of use and a privacy policy that can be read without signing in and are linked where people sign in. The privacy policy SHALL name what is stored, why, for how long, which companies receive it, how to delete it, and a contact address.

#### Scenario: Before signing in
- **WHEN** a person is on the sign-in screen
- **THEN** both texts are one click away, and the screen says that signing in accepts the terms

#### Scenario: What is really stored
- **WHEN** the stored data of an account is compared with the privacy policy
- **THEN** everything stored about the person is named in it

### Requirement: A restart loses nothing
When the server is stopped for a new version, it SHALL first store what it still holds in memory. Open rounds SHALL continue afterwards, and rounds whose time ran out meanwhile SHALL be finished.

#### Scenario: New version during a round
- **WHEN** a new version is put online while a person types in the terminal
- **THEN** the page connects again by itself within two minutes, the files are as before, the terminal is a new shell in the same sandbox and says so, and the log has no gap

#### Scenario: Broken version
- **WHEN** a new version does not start
- **THEN** the previous version goes back online without the owner doing anything on the server, and the broken one is not tried again

### Requirement: New versions go online by themselves
A change of the main branch SHALL be online within ten minutes without the owner doing anything, when it passes the type checks and tests. No key for the hosting service SHALL be stored at GitHub.

#### Scenario: Merge
- **WHEN** a change that passes the tests is merged
- **THEN** the public address answers with it within ten minutes

#### Scenario: Broken test
- **WHEN** a change is merged with which a test fails
- **THEN** it does not go online, and the owner gets an email

### Requirement: The owner learns of trouble
The owner SHALL get an email when the service does not answer, when the app itself reports trouble, and when the cost at AWS passes a set amount. Logs and emails MUST NOT contain names, email addresses, keys, visitors' network addresses or the content of rounds.

#### Scenario: Server stopped
- **WHEN** the application stops and does not come back
- **THEN** the owner has an email within 10 minutes

#### Scenario: Reading the log
- **WHEN** the log of a day with rounds, errors and sign-ins is searched for the players' names, addresses, keys and files
- **THEN** none of them is found

### Requirement: Use at a glance
The owner SHALL be able to see, with one command, how many people and rounds there were today, how much sandbox time was used from the shared amount, and how full the database is. The answer names no person.

#### Scenario: Daily look
- **WHEN** the owner runs the command
- **THEN** it shows these numbers beside their limits
