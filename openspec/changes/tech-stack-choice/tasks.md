# Tasks

Every port follows decisions 2 and 3 of `design.md`. "Verified" for a version means: `npm run verify-challenges -- --problem <id>` passes, the request comparison with the original version finds no difference, and the tests pass with the system date a year apart.

## 1. The stack choice

- [x] 1.1 Add `problem` and `stackName` to the challenge definition and the listing, and set `stackName` on the existing challenges. Verify with unit tests that a challenge without them is its own problem, and that attempts stored earlier open as before.
- [x] 1.2 Make the verifier compare the versions of a problem, and add `--problem` and `--stack`. Verify with tests on fixtures: a changed ticket, a missing bug, a test with another title and a different task text each fail with a message naming the versions. Describe the rules in `docs/authoring-bugs.md`.
- [x] 1.3 Group versions on the setup screen with a stack control and a remembered choice. Verify with component tests for the `practice-ide` scenarios, and in the browser in both themes, by keyboard, at phone width and with reduced motion, using a fixture problem with two versions.
- [x] 1.4 Name the stack in the report, on screen and in Markdown. Verify with report tests, including a stored report without one and unchanged scores.
- [x] 1.5 Choose planted flaw kinds by runtime. Verify with tests that Express draws are unchanged over many seeds and Django never draws a missing `await`.

## 2. Movie Watchlist in Django

- [x] 2.1 Write the request comparison script and the Movie Watchlist request list, covering every route and its error answers. Verify that the Express version compared with itself passes and that a version with a bug applied is reported.
- [x] 2.2 Write the Django service and its tests. Verify with `npm run verify-challenges -- --challenge movie-watchlist-django` on the empty pool and the request comparison.
- [x] 2.3 Port the 19 bugs. Verify the version, then play a short attempt in the browser: choose Django, fix one bug, finish, and see Django in the report.

## 3. Java in the sandbox

- [x] 3.1 Add the JDK, Maven, `MAVEN_ARGS` and the `lab-java-test` script to the sandbox image and raise the image version to 4. Verify that `npm run setup` builds it, reports existing packages as up to date, and that the sandbox integration tests pass.
- [x] 3.2 Add the `java` runtime to the server and `scripts/lib.mjs` with its setup command, and let setup copy an existing volume with the same hash. Verify with unit tests that existing lock hashes are unchanged and both tables agree, and with an integration test on the Movie Watchlist's Spring Boot version, without network: `mvn test`, `mvn spring-boot:run` with `curl`, and a refused write to `/opt/m2`.
- [x] 3.3 Hide `target` folders. Verify with tests for the tree, the assistant's tools, the diff, the staging copy and bug drafts, including a planted class file.
- [x] 3.4 Add the `junit-java` reader, and report code that does not compile and an app that cannot start as errored. Verify with unit tests on reports captured from real runs (pass, fail, a failure in a class's setup, a nested class, a skipped test) and integration tests that the reason is shown and the last score kept.
- [x] 3.5 Add the Java run-command pattern. Verify with scorecard tests for the commands in decision 11 and unchanged reports for stored Express and Django attempts.
- [x] 3.6 Describe Java versions in `README.md` (with the download size) and `docs/authoring-bugs.md`. Verify the documented commands run as written.

## 4. Movie Watchlist in Spring Boot

- [x] 4.1 Write the shared `pom.xml`, the Spring Boot service and its tests. Verify on the empty pool, with the request comparison, that `mvn test` gives the same results as a scored run, and that one scored run takes under 10 seconds.
- [x] 4.2 Declare the protected files. Verify with integration tests: an edited test, an edited `pom.xml`, changed application settings, planted JUnit settings with an extension that hides failures, planted `META-INF` files, and an application class named like a JUnit class.
- [x] 4.3 Port the 19 bugs. Verify the version, then play an attempt in the browser: Java and XML highlighting, `mvn test`, `mvn spring-boot:run` and `curl` in the terminal, a compile error, a fix raising the score to 1 of 6, the report and the replay.

## 5. Issue Tracker

- [x] 5.1 Write its request list and the Django version with its 10 bugs. Verify the version.
- [x] 5.2 Write the Spring Boot version with its 10 bugs. Verify the version.

## 6. Loan Service

- [x] 6.1 Write its request list and the Django version with its 10 bugs. Verify the version, with the repayment schedule equal to the cent for a range of amounts, rates and terms.
- [x] 6.2 Write the Spring Boot version with its 10 bugs. Verify the version, with the same schedule check.

## 7. Community Board

- [x] 7.1 Write its request list and the Django version with its 10 bugs. Verify the version, including sign-in, reset links and their expiry.
- [x] 7.2 Write the Spring Boot version with its 10 bugs. Verify the version, with the same checks.

## 8. Event Booking

- [x] 8.1 Write its request list and the Express version with its 18 bugs. Verify the version.
- [x] 8.2 Write the Spring Boot version with its 18 bugs. Verify the version.

## 9. The whole set

- [x] 9.1 Update `PLAN.md` sections 8 and 11, `README.md`, `PRODUCT.md` and the landing page, changing only the lines about challenges and stacks. Verify each claim against the code.
- [x] 9.2 Start an attempt on all fifteen versions through the API. Verify for each that six tests fail, at least ten pass, and applying the fixes raises the score to 6 of 6.
- [x] 9.3 Run the content and integrity checks of `PLAN.md` section 14, `npm test` with Docker running, both type checks, the full `npm run verify-challenges` and `openspec validate tech-stack-choice --strict`. Verify all pass.

## Workflow follow-up

- Stop for review after each task group.
- Open a pull request per finished problem, after the Django and Maze Solver ones are merged. Archive the change and sync its specs at the end. Milestone 8 is then complete.
