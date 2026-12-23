# Spec Delta

## ADDED Requirements

### Requirement: Run commands follow the challenge's runtime
A terminal command SHALL count as running the code when it runs the tests, the service or a request to it with the tools of the challenge's runtime. Adding a runtime MUST NOT change the report of an attempt on a challenge of another runtime.

#### Scenario: Python command before the first change
- **WHEN** on a Python challenge the candidate runs the test runner in the terminal before changing any code
- **THEN** reproducing before fixing is scored as it would be for a run with Run tests

#### Scenario: Existing Node attempt
- **WHEN** the report of an attempt on an Express challenge is generated again after Python support exists
- **THEN** its signals, scores and band are the same as before
