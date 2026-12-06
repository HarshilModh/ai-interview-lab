# Spec Delta

## ADDED Requirements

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
