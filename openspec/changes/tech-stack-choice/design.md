# Design

## Context

Motivation is in `proposal.md`. Today a challenge is one folder in `challenges/` with its own ID, code, tests and bug pool. The ID is stored in every attempt and names its package volume and bug drafts. `django-event-booking` left a runtime table (`server/src/runtimes.ts`, mirrored in `scripts/lib.mjs`), one shared sandbox image and a JUnit XML reader.

The approach was tried on 28 December 2026 with a three-class Spring Boot 4.1.4 app, in a temporary copy of the image under the sandbox's real limits (no network, 2 CPUs, 2 GB, unprivileged, packages read-only):

| Tried | Result |
|---|---|
| Compile and run the tests with `javac` and the JUnit console runner | 2.9 s; about 4.1 s with four at once; one report file |
| The same with `mvn test`, offline | 4.5 s; about 7.2 s with four at once |
| `mvn spring-boot:run`, offline, then `curl` | Answers in about 4.5 s |
| A compile error | No report, so the run counts as errored |
| An invalid query, so the app cannot start | Every test fails, which would score 0 (decision 9) |
| Test settings planted in `src/main/resources` | **Every test passed** (decision 10) |

## Goals / Non-Goals

**Goals:** the same problem in each stack, checked by a tool and not by eye; code a developer of that stack would find natural; existing attempts untouched; something new to play after almost every task group; scored Java runs of a few seconds.

**Non-Goals:** generating one version from another; sharing code between versions; one image per runtime; closing the known limit that code under test shares a process with the tests.

## Decisions

### 1. A version is a challenge that names its problem
Each version is an ordinary challenge folder with two more fields: `"problem": "movie-watchlist"` and `"stackName": "Django"`. Existing folders keep their IDs; new ones add the stack (`movie-watchlist-django`, `movie-watchlist-spring`, `event-booking-express`). A challenge without the fields is its own problem, as Maze Solver stays.

Attempts, volumes, drafts, scoring, reports and replays all go by challenge ID, so they work unchanged. Alternative, one folder per problem with a folder per stack inside: tidier to look at, but it moves every existing challenge and needs a stack in every stored attempt and command.

### 2. Shared text is repeated and checked
Title, summary, task text, tickets and categories are written in each version, so a folder is complete by itself. The verifier compares the versions of a problem before it runs any test: these texts, the time limit, `bugCount` and the set of bug IDs must be equal. The fix text, the patch and the test name differ by stack.

It also compares each bug's test title by its words, ignoring case, spaces, punctuation and a leading `test`. `the second page continues where the first page ended`, `test_the_second_page_continues_...` and `theSecondPageContinues...` count as the same, so a ticket checks the same behaviour everywhere. A Jest name starts with its `describe` titles, so there the other version's title must be its ending.

`conflictsWith` may differ, because which patches collide depends on the code.

`npm run verify-challenges` gains `--problem <id>` and `--stack <name>`.

### 3. Porting a problem
The existing version's repository `README.md`, tests and bug pool are the specification. A port is written in this order: API and rules, then every test, then the bugs. Statuses, field names, error bodies, sample data and rounding match. Idioms do not have to: Django versions follow Event Booking's layers, Spring Boot versions use controllers → services → repositories → entities with records for requests and responses, and Express versions follow the existing ones.

To check "same request, same answer", a script starts two versions with their sample data, sends both the requests listed in `challenges/<problem>/requests.json` and compares status and body. The list lives in the original version's folder, outside `solution/`, so a candidate never sees it. Values that differ by nature (tokens, times) are named in the list and compared by type.

A bug is ported as the same mistake where the language allows it, and otherwise as the nearest natural one with the same symptom.

Tests go through the HTTP layer and clear the data before each test. In Spring Boot they do not wrap each test in a transaction, the usual shortcut, because it would hide changes that are never saved, which several bugs are about.

### 4. The choice in the picker
The server's listing stays one entry per version, with `problem` and `stackName` added; the web app groups them. A card shows the problem once, with a small segmented control for the stack using the existing `segmented` style and radio semantics, above the chips that list the chosen version's tools. Start sends the chosen version's ID, so the start request does not change.

One preferred stack is kept in `localStorage`. Choosing a stack on any card sets it, so all cards that have it follow: a candidate usually practises for one stack at a time. Alternative, one control above the whole list: it cannot say what happens on a card without that stack.

Changed with the redesign of the challenge page (accounts-and-database, group 6): there is now one control above the list. The choice was already the same for all cards, so repeating it on each made them tall without adding anything. Each row still lists the tools of the version it starts, which says what happens where the chosen stack does not exist, and its Start button is announced with the problem and the stack. With nothing chosen yet, all problems show the first stack, Express.

The report's challenge entry gains the stack; reports stored without it still open.

### 5. Spring Boot 4.1 on Java 21, in the same image
Spring Boot 4.1 has free support until July 2027; 3.5 lost it in June 2026. Java 21 is a long-term release that 4.1 supports. The JDK and Maven are copied from the official Maven image, at an exact version, and `imageVersion` becomes 4. Alternatives: Debian's own package, which is Java 17 only; a separate Java image, which would save Node and Python users about 320 MB but means a second image to build, health-check and version.

### 6. Packages in a Maven repository in a volume
The runtime entry is `java`: `depsFiles` is `pom.xml`, mounted read-only at `/opt/m2`. Setup copies `pom.xml` beside a generated one-class app with one test and runs `mvn package` with strict checksums, so the test and packaging plugins are downloaded too; `dependency:go-offline` misses the ones Maven picks while running. It also writes the test classpath to `/opt/m2/classpath` for decision 7. Every package version is fixed by `pom.xml` and its Spring Boot parent. The five Spring Boot versions use the same `pom.xml`, so their lock hashes are equal; when a volume with the wanted hash already exists, setup copies it instead of downloading again. This works for every runtime.

In the terminal, `MAVEN_ARGS` sets offline mode, a writable repository in the home folder and `/opt/m2/repository` as its read-only tail (`maven.repo.local.tail`, Maven 3.9). The Maven documentation calls the tail feature experimental, so only the terminal relies on it, never a score. Setup clears `MAVEN_ARGS`.

### 7. Scored runs use `javac` and the JUnit console runner, not Maven
`testCmd` calls `lab-java-test`, a script in the image. It compiles the application and then the tests into the home folder, and starts the console runner with `--reports-dir=/out`. It is faster than Maven, writes one report where Maven writes one per class, and does not run build plugins. `typecheckCmd` is the same script with `--compile-only`. The runner comes from `junit-platform-console`, a test dependency in `pom.xml`, so its version always matches JUnit's.

The candidate's `mvn test` runs the same tests. A check compares the two results on the solution and on a drawn attempt.

### 8. A reader for Java reports
`junit-java` builds on the existing JUnit reader. Java reports name no file, and the verifier needs one, so it is worked out from the class name (`dev.watchlist.MoviesTest` is `src/test/java/dev/watchlist/MoviesTest.java`; a nested class belongs to its outer one). A test's name is the class and the method without `()`. Alternative, changing the existing reader: it would guess files for pytest reports too.

### 9. An app that cannot start is an errored run
A single bad query or missing bean stops the whole application, and every test would fail, dropping the score to 0. Spring calls an `ApplicationContextFailureProcessor` when that happens. Each version's (protected) test folder registers one that prints the reason and stops the run before a report is written. The trial confirmed no report is left. This matches what Django's `manage.py check` does.

### 10. Integrity
JUnit and Spring both read settings from anywhere on the classpath, including the application's own resources. In the trial, two added files and one class made every failing test pass. Two independent defences:
- **Order:** libraries first, then tests, then the application. The tests folder has its own `junit-platform.properties` with automatic extensions off, and JUnit takes the first it finds. An application class cannot replace a library's.
- **Protected files:** `src/test/**`, `pom.xml`, `.mvn/**`, `**/junit-platform.properties`, `src/main/resources/META-INF/**`, `src/main/resources/application*` and `src/main/resources/config/**`. Added ones are dropped from a scored run and named in the result, as today.

`target` joins the hidden folder names in both lists. The rule goes by folder name, so no challenge may have a source folder called `target`; `docs/authoring-bugs.md` will say so.

### 11. Run commands
The Java pattern counts `mvn` with `test`, `verify`, `package`, `install` or `spring-boot:run`, `java -jar`, and the HTTP tools, only where a command can start (as the Python one does). `mvn compile`, `mvn -v`, `mvn dependency:tree` and any `mvn` command with `-DskipTests` that starts nothing do not count. The other patterns stay as they are, so no scoring rules version changes.

### 12. Planted flaw kinds by runtime
Each runtime lists the flaw kinds that make sense; Node keeps all six in the same order, so its draws do not change. Python and Java leave out the missing `await`. An unfinished Django attempt may get different kinds for its remaining prompts; flaws already logged keep the kind they were logged with.

## Risks / Trade-offs

- [This is a lot of content: ten services and 134 bugs] → One problem at a time, each finished and reviewed before the next. Stopping after any group leaves a working product.
- [Versions drift apart when a problem is corrected later] → The verifier compares texts, pools and test titles; the request comparison is run for both ports of a problem before it is accepted.
- [Playing the same problem in a second stack is easier, because the tickets are known] → Accepted: that is useful when learning a stack, and each attempt still draws six bugs.
- [Verification takes about an hour] → `--problem` and `--stack` while working; the full run only at the end.
- [Setup must be run again for each new version] → The health check already says so. Packages are copied, not downloaded, when another version has the same ones.
- [Two ways to run Java tests could disagree] → The comparison in decision 7 is part of the checks.
- [Long Java stack traces in the results panel] → Application logs are quiet in tests; checked in the browser.

## Migration Plan

Merge a group, then `npm run setup`. To roll back, revert and run setup again. Attempts on the existing versions are unaffected either way; an attempt on a version that was reverted cannot be opened, as with any removed challenge today.
