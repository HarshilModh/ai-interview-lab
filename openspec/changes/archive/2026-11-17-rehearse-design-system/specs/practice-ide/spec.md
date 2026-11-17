# Spec Delta

## ADDED Requirements

### Requirement: Theme toggle in the top bar
The top bar SHALL contain a control that switches between light and dark, labelled for assistive technology with the theme it switches to.

#### Scenario: Toggle during an attempt
- **WHEN** the candidate switches theme while editing a file with unsaved changes and a terminal running a command
- **THEN** the theme changes, the unsaved changes and the editor's undo history are kept, and the terminal's session and scrollback are kept

### Requirement: Editor and terminal follow the theme
The code editor and the terminal SHALL use colour themes derived from the product's palette for both light and dark, including syntax colours, selection, cursor and the terminal's sixteen colours.

#### Scenario: Readable in both themes
- **WHEN** a TypeScript file is open and a coloured command output is in the terminal
- **THEN** code and output are readable in both themes, with the syntax and terminal colours meeting the contrast floor against their backgrounds
