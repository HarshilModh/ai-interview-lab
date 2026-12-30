## ADDED Requirements

### Requirement: Files stay in step with a cloud sandbox
In a cloud round, a change made in the editor SHALL be in the sandbox before the save is confirmed, and a change made in the sandbox SHALL be seen by the file tree, the editor, the assistant, the stale-save check and scored runs from the moment the command that made it has ended. When the files cannot be brought in step, the action SHALL fail with a reason and MUST NOT use old files silently.

#### Scenario: Editor to terminal
- **WHEN** a file is saved in the editor and a command then prints it in the terminal
- **THEN** the new content is printed

#### Scenario: Terminal to editor
- **WHEN** a command in the terminal changes, adds and deletes files
- **THEN** the tree and the open files show all three changes without a reload

#### Scenario: Stale save
- **WHEN** a file open in the editor was changed in the terminal and is then saved in the editor
- **THEN** the save is reported as a conflict, as in a local round

#### Scenario: Scoring a terminal edit
- **WHEN** a fix is made with a terminal command and the tests are run for scoring
- **THEN** the score counts the fix

#### Scenario: Connection lost
- **WHEN** the cloud sandbox cannot be reached and the candidate runs the tests
- **THEN** the run is refused with a reason and the score is unchanged

### Requirement: Files from a cloud sandbox are untrusted
Files brought back from a cloud sandbox SHALL be written only inside the attempt's workspace on the server, whatever names, links or archive entries the sandbox sends. Their total size and number SHALL be limited, and exceeding a limit SHALL be reported with the reason and never fill the server's disk.

#### Scenario: Path outside the workspace
- **WHEN** the sandbox reports a file whose path leads outside the workspace, directly or through a link
- **THEN** nothing is written outside the workspace

#### Scenario: Too much data
- **WHEN** a command in the sandbox writes more than the limit into the workspace
- **THEN** the candidate is told which limit was exceeded, and test runs are refused until the files are removed

#### Scenario: Time runs out over a limit
- **WHEN** the time of a round runs out while its workspace is over a limit
- **THEN** the round is scored with the files as last brought in step, and the report says so

### Requirement: A cloud sandbox holds no secrets
A cloud sandbox SHALL receive only the attempt's workspace files, the dependencies and the tools. It MUST NOT receive the bug definitions, solutions, locked stages, drawn bugs, session log, AI keys or the cloud service's key. Programs in it MUST NOT be reachable from the internet, and the candidate MUST NOT be able to obtain access rights to the cloud account from inside it.

#### Scenario: Prepared images
- **WHEN** a prepared cloud image is searched for the text of a bug's fix or a solution file
- **THEN** nothing is found

#### Scenario: Service not public
- **WHEN** the challenge's service runs in the sandbox and its public address is requested from the internet
- **THEN** the service's answer is not returned

#### Scenario: Looking for access
- **WHEN** the candidate searches the environment, the files and the processes of the sandbox
- **THEN** no key or token for the cloud account is readable

### Requirement: Unused cloud sandboxes are paused
A cloud sandbox SHALL be paused after 10 minutes without use: no file opened or changed, no terminal input or output, no test run and no message to the assistant. What the page does by itself is not use. It SHALL continue on its next use with its files and running programs as they were. A round MUST be able to run longer than the cloud service lets one sandbox run without a pause.

#### Scenario: Idle round
- **WHEN** a round is left alone for more than 10 minutes and the candidate then types in the terminal
- **THEN** the same shell answers, and a service that was running still runs

#### Scenario: Longer than an hour
- **WHEN** a round is in use for more than 60 minutes
- **THEN** it continues with the same files and terminals, after an interruption of at most 20 seconds that the page explains

### Requirement: Cloud use is limited and recorded
The system SHALL limit how many cloud sandboxes run at once, and SHALL refuse a new round or run above the limit with a reason that says to try again later. For each attempt it SHALL record how long its cloud sandboxes ran.

#### Scenario: Limit reached
- **WHEN** the limit is reached and another round is started
- **THEN** it is refused with the reason and no attempt is left behind

#### Scenario: Time recorded
- **WHEN** a cloud round has ended
- **THEN** its record holds the running time of its sandbox and of its scored runs, without paused time

#### Scenario: Credit used up
- **WHEN** the cloud service refuses because the account has no credit left
- **THEN** the message says so, and the files of running rounds are kept

## MODIFIED Requirements

### Requirement: Only the attempt workspace is visible
The sandbox SHALL expose the attempt's workspace and its read-only dependencies, and MUST NOT expose any other path of the server's computer, including the challenge's solution and bug definitions.

#### Scenario: Host home folders are absent
- **WHEN** a command in the sandbox lists the host's user folders
- **THEN** the path does not exist

#### Scenario: Workspace edits are visible immediately
- **WHEN** a file in the attempt workspace is saved through the file API
- **THEN** the next command in the sandbox sees the new content, and the candidate does nothing to bring it there

### Requirement: Sandbox removal
The system SHALL remove an attempt's sandbox when the attempt ends. When the server starts, it SHALL remove sandboxes left over from its own earlier run, except that a cloud sandbox of an attempt that has not ended is kept and used again. It MUST NOT remove a cloud sandbox that another installation started.

#### Scenario: Ending an attempt
- **WHEN** an attempt is ended
- **THEN** its sandbox no longer exists and its workspace files remain on disk

#### Scenario: Orphans after a crash
- **WHEN** the server starts and sandboxes from an earlier run exist whose attempts have ended or are unknown
- **THEN** those sandboxes are removed

#### Scenario: Cloud round across a restart
- **WHEN** a file is changed in the terminal of a cloud round and the server is stopped at once and started again
- **THEN** the round continues with that change

#### Scenario: Same account, other computer
- **WHEN** two installations use the same cloud account and one of them starts
- **THEN** the other's sandboxes keep running

### Requirement: Availability is reported, never bypassed
The system SHALL report whether the sandbox of its mode is available and whether its setup has been completed, with a message about that sandbox, and MUST NOT run candidate code outside a sandbox under any condition. It MUST NOT use the other mode's sandbox instead.

#### Scenario: Engine not running
- **WHEN** local mode is used, the engine is not running and an attempt is requested
- **THEN** the request is refused with a reason that says the engine must be started, and no code is run

#### Scenario: Setup not done
- **WHEN** the sandbox image or the challenge's dependencies are missing
- **THEN** the system reports that setup must be run, and names the setup command of the mode

#### Scenario: Cloud key missing or refused
- **WHEN** hosted mode is used and the key of the cloud sandbox service is missing or refused
- **THEN** the reason names the setting to correct, does not show the key, and no code is run
