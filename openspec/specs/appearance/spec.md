# appearance Specification

## Purpose
Defines how the product looks and identifies itself: its light and dark themes, how a theme is chosen and remembered, its name and logo, and the accessibility floor every screen meets.

## Requirements

### Requirement: Light and dark themes
The interface SHALL offer a light theme and a dark theme that cover every screen, including the code editor and the terminal.

#### Scenario: Whole interface follows
- **WHEN** the theme changes from light to dark
- **THEN** every panel, the editor's text and background, and the terminal's colours change together, with no part left in the other theme

### Requirement: Default follows the system
Until the candidate chooses a theme, the interface SHALL use the operating system's light or dark preference and follow it if it changes.

#### Scenario: System in dark mode
- **WHEN** the app is opened for the first time on a system set to dark
- **THEN** it opens in the dark theme

#### Scenario: System changes while open
- **WHEN** no theme has been chosen and the system switches from light to dark
- **THEN** the interface switches to dark without a reload

### Requirement: Choosing a theme
The candidate SHALL be able to switch theme from any screen, and the choice SHALL be remembered on that browser and override the system preference.

#### Scenario: Remembered
- **WHEN** the candidate picks dark and reloads the page
- **THEN** the page opens in dark, even if the system is set to light

#### Scenario: No flash on load
- **WHEN** a page loads with a remembered theme
- **THEN** the first paint is already in that theme

#### Scenario: Storage unavailable
- **WHEN** the browser refuses storage
- **THEN** the toggle still works for the session and the default is the system preference

### Requirement: Product name and logo
The interface SHALL identify the product as Rehearse, with its logo in the top bar and on the challenge picker, and the browser tab SHALL show the product name and the logo as its icon.

#### Scenario: Browser tab
- **WHEN** the app is open in a browser tab
- **THEN** the tab shows the Rehearse icon and a title that includes Rehearse

#### Scenario: Old name gone
- **WHEN** any screen of the app is shown
- **THEN** the former product name does not appear

### Requirement: Works offline
Fonts, icons and the logo SHALL be served by the app itself, so that the interface looks the same with no network.

#### Scenario: No network
- **WHEN** the app is used with the network disconnected
- **THEN** text is set in the product's fonts and the logo and icons render

### Requirement: Contrast
In both themes, body text, labels and placeholder text SHALL have a contrast ratio of at least 4.5:1 against their background, large text and non-text indicators (focus rings, control borders that identify a control, status dots) at least 3:1, and pass and fail states SHALL differ by more than colour alone.

#### Scenario: Measured
- **WHEN** the colour pairs used by the interface are measured in each theme
- **THEN** every pair meets its threshold

#### Scenario: Status without colour
- **WHEN** a test result is shown
- **THEN** its state is also conveyed by a word or symbol, not by colour only

### Requirement: Visible focus
Every interactive element SHALL show a visible focus indicator when reached by keyboard, in both themes.

#### Scenario: Tab through the top bar
- **WHEN** the candidate tabs through the top bar's controls
- **THEN** each one shows a focus ring that meets the non-text contrast threshold

### Requirement: Reduced motion
When the system asks for reduced motion, the interface SHALL remove non-essential animation and transitions.

#### Scenario: Reduced motion on
- **WHEN** reduced motion is requested and the theme is switched or a panel changes
- **THEN** the change happens without animation
