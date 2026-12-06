# attempt-workspace Specification

## Purpose

Gives each practice attempt its own copy of a challenge's starting repository and lets the candidate browse and edit it safely, without ever touching files outside that copy.

## Requirements

### Requirement: Starting an attempt
The system SHALL start an attempt for a chosen challenge by creating a fresh workspace containing the challenge's starting repository and starting the attempt's sandbox, and SHALL return the attempt's ID, its task text and its status.

#### Scenario: Fresh workspace
- **WHEN** two attempts are started on the same challenge
- **THEN** each has its own workspace, and edits in one do not appear in the other

#### Scenario: Unknown challenge
- **WHEN** an attempt is requested for a challenge that does not exist
- **THEN** the request is rejected as not found and nothing is created

### Requirement: Attempt status
The system SHALL report an attempt's status, including whether its sandbox is running, its current score and whether it has ended.

#### Scenario: Status after reload
- **WHEN** the browser is reloaded during an attempt
- **THEN** the attempt's status, file tree and last score can be fetched again and the attempt continues

### Requirement: File tree
The system SHALL return the tree of files and folders in an attempt's workspace, excluding installed dependencies and tool output folders.

#### Scenario: Dependencies hidden
- **WHEN** the file tree is requested
- **THEN** the dependency folder is not listed

### Requirement: Reading and writing files
The system SHALL let the candidate read a file, save changes to a file and create a new file within the attempt's workspace.

#### Scenario: Save then read
- **WHEN** a file is saved with new content and then read
- **THEN** the new content is returned

#### Scenario: Create a file
- **WHEN** a file is created at a new path inside the workspace, including in a folder that does not exist yet
- **THEN** the file exists and appears in the tree

#### Scenario: Missing file
- **WHEN** a file that does not exist is read
- **THEN** the request is rejected as not found

### Requirement: Path guard
Every file operation MUST be confined to the attempt's workspace. A path that resolves outside it, including through `..` segments, an absolute path or a symbolic link, MUST be rejected without reading or writing anything.

#### Scenario: Traversal
- **WHEN** a read is requested for `../../etc/passwd`
- **THEN** the request is rejected and no file content is returned

#### Scenario: Absolute path
- **WHEN** a write is requested for an absolute path outside the workspace
- **THEN** the request is rejected and nothing is written

#### Scenario: Symbolic link pointing out
- **WHEN** a read is requested for a path inside the workspace that is a symbolic link to a file outside it
- **THEN** the request is rejected and no file content is returned

### Requirement: Ending an attempt
The system SHALL let the candidate end an attempt, after which its sandbox is removed, its workspace files are kept, and further edits and test runs are refused.

#### Scenario: Edits after ending
- **WHEN** a file save is requested for an ended attempt
- **THEN** the request is refused and the file is unchanged

### Requirement: Local access only
In the local phase the server SHALL accept connections from the local machine only.

#### Scenario: Not reachable from the network
- **WHEN** another machine on the same network tries to connect to the server's port
- **THEN** the connection is not accepted

### Requirement: Baseline
Each attempt SHALL keep an unmodifiable copy of its starting repository, the baseline, for the life of the attempt.

#### Scenario: Baseline survives edits
- **WHEN** the candidate edits and deletes files in the workspace
- **THEN** the baseline still holds every file as it was when the attempt started

#### Scenario: Not writable by the candidate
- **WHEN** a command in the attempt's terminal or a file API request tries to change the baseline
- **THEN** nothing in the baseline changes

### Requirement: Session data is hidden
The attempt's record, event log, snapshots, transcript and run results MUST NOT be listed in the file tree, readable or writable through the file API, or present in the attempt's sandbox.

#### Scenario: Not in the tree
- **WHEN** the file tree is requested
- **THEN** only workspace files are listed

### Requirement: Stale saves are detected
When a file has changed on disk since the browser last read it, a save from the browser SHALL be refused unless the candidate confirms overwriting, and a file read SHALL return a version identifier the browser can send back.

#### Scenario: Changed in the terminal
- **WHEN** a file open in the editor is changed from the terminal and the candidate then saves their own edit
- **THEN** the save is refused with a reason saying the file changed on disk

#### Scenario: Confirmed overwrite
- **WHEN** the candidate confirms overwriting after such a refusal
- **THEN** the file is saved with the editor's content

### Requirement: Earlier attempts keep working
Attempts created before the baseline and session data existed SHALL be upgraded when first used, without losing workspace files or the last score.

#### Scenario: Old attempt opened
- **WHEN** an attempt created by the previous layout is opened
- **THEN** it has a baseline and session data, its workspace files and last score are unchanged, and tests can be run

### Requirement: Finishing state
An attempt SHALL have a state between active and ended in which it is frozen and waiting for the candidate's explanations, and its status SHALL report that state.

#### Scenario: Status while finishing
- **WHEN** the status of an attempt in the explain step is requested
- **THEN** it reports that the attempt is finishing, with its final score

#### Scenario: Files stay readable
- **WHEN** a file is read while the attempt is finishing or ended
- **THEN** its content is returned

### Requirement: Assistant settings are fixed at start
Starting an attempt SHALL accept the assistant settings (on or off, context mode, and optionally the provider, the starting tier and a budget of 1 to 200 or no limit) and record them with the token cap, the starting provider, each tier's model ID and the context window size, and the models and context window of every other provider that is usable; unchosen values come from the configuration. Without a provider in the request, the configured default provider SHALL be used when it is usable, otherwise the first usable provider in the order Gemini, Claude. These MUST NOT change for the life of the attempt, except the provider and tier used for each prompt. When no provider is usable, the attempt SHALL start with the assistant off.

#### Scenario: Settings recorded
- **WHEN** an attempt is started with the assistant on in current-file mode
- **THEN** the attempt's record holds the assistant as on, current-file mode, the budget, the token cap, the tier, the provider, the model ID of each tier and the context window size

#### Scenario: Budget and tier chosen
- **WHEN** an attempt is started with the weak tier and no message limit
- **THEN** the record holds the weak tier and no budget, and prompts are never refused for lack of messages

#### Scenario: Invalid choice
- **WHEN** an attempt is started with a tier other than strong or weak, or a budget that is not a whole number from 1 to 200 or null
- **THEN** the request is refused with a 400 and no attempt is created

#### Scenario: Configuration changes mid-attempt
- **WHEN** the configured message budget or model changes while an attempt is active
- **THEN** that attempt keeps the budget and model it started with

#### Scenario: No provider
- **WHEN** an attempt is started with the assistant on but no provider is usable
- **THEN** the attempt starts with the assistant off and the response says why

#### Scenario: Provider chosen
- **WHEN** both providers are usable and an attempt is started with the assistant on and Claude as the provider
- **THEN** the record holds Claude as the provider and Claude's model ID for each tier

#### Scenario: Both providers recorded
- **WHEN** both providers are usable and an attempt is started with Claude as the provider
- **THEN** the record holds Claude as the starting provider and also holds Gemini's model ID for each tier and its context window, so a prompt can use either

#### Scenario: Default provider
- **WHEN** both providers are usable, the configured default is Claude, and an attempt is started without a provider
- **THEN** the record holds Claude as the provider

#### Scenario: Default provider not usable
- **WHEN** the configured default is Claude, only a Gemini key is set, and an attempt is started without a provider
- **THEN** the record holds Gemini as the provider

#### Scenario: Unknown or unusable provider
- **WHEN** an attempt is started with a provider the server does not know, or one that is not usable
- **THEN** the request is refused with a 400 that says why, and no attempt is created

### Requirement: Attempt status includes the assistant
The attempt's status SHALL include its assistant settings, the messages left and the tokens used, and SHALL NOT include any credential.

#### Scenario: After two prompts
- **WHEN** a candidate with a budget of 15 has sent two prompts that received replies
- **THEN** the status reports 13 messages left and the tokens used so far

### Requirement: Attempts without assistant settings
Attempts created before assistant settings existed SHALL be treated as having no assistant.

#### Scenario: Older attempt
- **WHEN** an attempt record with no assistant settings is loaded
- **THEN** its status reports the assistant as off and its report treats the round as having no assistant

### Requirement: An attempt's bugs are drawn from a recorded seed
Starting an attempt SHALL pick a new random seed, draw the challenge's number of bugs from its pool with that seed, and record the seed and the drawn bugs with the attempt. The seed and the drawn bug IDs MUST NOT be sent to the browser during the attempt, and MUST NOT be written to the session log.

#### Scenario: Seed recorded
- **WHEN** an attempt is started on the movie watchlist challenge
- **THEN** its record holds a seed and six drawn bug IDs, and drawing the pool again with that seed gives the same six bugs

#### Scenario: Not in the session log
- **WHEN** the session log of a new attempt is read
- **THEN** its start event gives the number of bugs but neither the seed nor any bug ID

#### Scenario: Not sent to the browser
- **WHEN** the status, task or file tree of an active attempt is requested
- **THEN** the response contains neither the seed nor any bug ID

#### Scenario: Attempt from before pools
- **WHEN** an attempt started before bug pools existed is opened
- **THEN** it keeps the bugs it was given, works as before, and has no seed
