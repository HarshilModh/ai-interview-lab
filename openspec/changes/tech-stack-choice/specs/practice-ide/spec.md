# Spec Delta

## ADDED Requirements

### Requirement: Choosing the tech stack
The setup screen SHALL show each problem once, offer one choice of the stacks for all problems, and start the attempt in the chosen one. It SHALL remember the last stack chosen in this browser and select it for every problem that has it. A problem with one stack SHALL show that stack without a choice.

#### Scenario: Choosing a stack
- **WHEN** the candidate chooses Spring Boot and starts the movie watchlist
- **THEN** the attempt opens with the Spring Boot repository, and its top bar names Spring Boot

#### Scenario: Remembered choice
- **WHEN** the candidate chose Django last and opens the setup screen again
- **THEN** Django is selected for every problem that has a Django version

#### Scenario: Problem without the remembered stack
- **WHEN** the remembered stack is not available for a problem
- **THEN** the problem shows one of its own stacks as selected, and the remembered choice is kept

#### Scenario: Keyboard and screen reader
- **WHEN** the choice is used with a keyboard or a screen reader
- **THEN** the arrow keys move between the stacks, each stack is announced with whether it is selected, and a problem's Start button is announced with the problem and its stack

### Requirement: Folders that hold only a folder
The file tree SHALL show a folder that holds nothing but one folder in a single row with it, naming both, so that files in deeply nested packages keep room for their names.

#### Scenario: Java packages
- **WHEN** the candidate opens a Spring Boot attempt
- **THEN** the folders `java`, `dev`, `practice` and `watchlist` are one row, and opening or closing it shows or hides what the last of them holds
