# Tasks

## 1. Python in the sandbox and setup

- [x] 1.1 Add `runtime` to the challenge definition with a runtime table (dependency files and mount point; the run-command pattern joins it in 5.1) mirrored in `scripts/lib.mjs`. Verify with unit tests that existing challenges default to `node` and their lock hashes are unchanged.
- [x] 1.2 Add `python3-venv`, `PATH` and `PYTHONDONTWRITEBYTECODE` to the sandbox image, raise the image version to 3, and teach `scripts/setup.mjs` to build a hashed virtual environment into a volume. Verify with `npm run setup` (Express volumes reported up to date) and the sandbox integration tests.
- [x] 1.3 Hide `__pycache__` and `.pytest_cache`, and leave them out of the starting repo and bug drafts. Verify with tests for the tree, the assistant tools, the diff and the staging copy, including a planted compiled file.
- [x] 1.4 Document the runtime field and Python setup in `README.md` and `docs/authoring-bugs.md`. Verify the documented commands run as written.

## 2. JUnit reports

- [x] 2.1 Add the `junit-xml` parser. Verify with unit tests on reports captured from a real pytest run: pass, fail, fixture error, collection error, skip, and an XML entity that must not expand.
- [x] 2.2 Make `scripts/verify-challenges.ts` use the server's parsers. Verify `npm run verify-challenges` reports the same results for the four Express challenges.

## 3. Event booking solution

- [x] 3.1 Write `challenges/event-booking/` with `challenge.json`, task `README.md`, pinned and hashed `requirements.txt`, and the layered service with its seed data. Verify with `npm run setup` and `npm run verify-challenges -- --challenge event-booking` on the empty pool.
- [x] 3.2 Write its API tests with a fixed clock, covering each domain rule in `design.md` decision 7. Verify they pass twice with the system date a year apart.
- [x] 3.3 Declare the protected files. Verify with integration tests: an edited test, an added `conftest.py` or `pytest.ini`, changed settings, a syntax error in a view, and a test file that cannot be imported.

## 4. Bug pool

- [x] 4.1 Author at least ten bugs, three or more of them deeper ones, each breaking one test, with tickets that name no file. Verify with `npm run verify-challenges -- --challenge event-booking`.
- [x] 4.2 Record the challenge in `PLAN.md` section 8 and `PRODUCT.md`, and on the landing page. Verify each claim against the code.

## 5. Scoring and the whole attempt

- [x] 5.1 Choose the run-command pattern by runtime. Verify with scorecard tests for the Python commands, and that stored Express attempts give identical reports.
- [x] 5.2 In the browser, play an event booking attempt: tickets, Python highlighting, the terminal (`pytest`, `runserver`, `curl`), Run tests, a fix raising the score to 1 of 6, Finish, the report and the replay.
- [x] 5.3 Run the content and integrity checks of `PLAN.md` section 14, `npm test` with Docker running, `npm run typecheck -w server`, `npm run typecheck -w web`, `npm run verify-challenges` and `openspec validate django-event-booking --strict`. Verify all pass.

## Workflow follow-up

- Open a pull request once the milestone 7 pull request is merged, then archive the change and sync its specs.
- Plan the staged Maze Solver next, then the Spring Boot repo.
