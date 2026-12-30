# Spec Delta

## ADDED Requirements

### Requirement: Planted flaws fit the stack
In a round with planted flaws, the system MUST ask the assistant only for kinds of flaw that can occur in the attempt's stack. The choice SHALL still be fixed by the attempt's seed and the prompt's position, and the kinds chosen in an Express attempt SHALL stay as they were.

#### Scenario: Stack without await
- **WHEN** a flaw is drawn in a Django or Spring Boot attempt
- **THEN** the kind asked for is never a missing await

#### Scenario: Express attempt
- **WHEN** a flaw is drawn in an Express attempt for a seed and position used before this change
- **THEN** the kind asked for is the same as before
