# Design

## Context

Motivation is in `proposal.md`. Today everything assumes Node: the image (`sandbox/Dockerfile`), setup (`npm ci` into a volume labelled with a hash of `package.json` and the lock file, in `scripts/setup.mjs` and `server/src/challenges.ts`), the one report parser (`jest-json`), a second Jest reader inside `scripts/verify-challenges.ts`, and the run-command pattern (`RUN_LIKE` in `grading/signals.ts`). The bug-pool machinery, the draw, scoring from per-test results and the editor are language-neutral.

## Goals / Non-Goals

**Goals:** add Python with one runtime switch per challenge; keep existing challenges, attempts and dependency volumes as they are; choose a report format Spring Boot can reuse.

**Non-Goals:** a plugin system for runtimes; per-runtime images; anything for Java.

## Decisions

### 1. A challenge declares `runtime`: `node` (default) or `python`
One table in the server maps a runtime to its dependency files and run-command pattern, mirrored in `scripts/lib.mjs` (which already mirrors the lock hash). The Node entry reproduces today's values, so existing volumes keep their label and are not reinstalled. Alternative, a field per detail in each `challenge.json`: repeated in every challenge and easy to get wrong.

### 2. One sandbox image, Python from the distribution
Add `python3-venv` to the existing image (Debian bookworm, Python 3.11, which the current long-term Django release supports) and raise `imageVersion` to 3. Alternative, one image per runtime: smaller downloads but more to build, health-check and clean up. Revisit when Java arrives.

### 3. Packages in a virtual environment in a volume
Setup creates `/opt/venv` in the challenge's volume from `solution/requirements.txt`, with every package (including transitive ones) pinned and hashed, using `pip install --require-hashes`. The volume is mounted read-only at `/opt/venv`; the image puts `/opt/venv/bin` on `PATH` for the terminal, and `testCmd` uses absolute paths because a login shell resets `PATH`.

### 4. pytest with JUnit XML
`testCmd`: `/opt/venv/bin/python manage.py check && /opt/venv/bin/pytest -p no:cacheprovider -o junit_family=xunit1 --junitxml=/out/junit.xml`. The `xunit1` form is the one that names each test's file, which the verifier needs to check that every test file is protected.
- `check` imports the URL configuration and everything behind it. Django otherwise imports views on the first request, so a syntax error would score as failing tests instead of "errored".
- JUnit XML is built into pytest and is what Java test runners write. Alternative, a pytest JSON plugin: another package and Python-only.
- A test's full name is `<classname> <name>`; that is what `bug.json` declares. A `<failure>` or `<error>` on a test is a failed test, a collection error or a crash of pytest itself is a file error, skipped tests are left out of the score and listed separately (the verifier counts them as failing). A test that fails and then fails to clean up is listed twice; it is merged into one.
- Parsed on the server with `fast-xml-parser`, entity processing off (only XML's own five characters and numbered ones are unescaped): the file is written inside the sandbox by code the candidate controls.
- `typecheckCmd` is `python -m compileall -q . && python manage.py check`, so no seeded bug can stop the project loading.

The verifier stops reading Jest JSON itself and calls the server's parsers, so the two cannot disagree.

### 5. Integrity
- `__pycache__` and `.pytest_cache` join the hidden folder names, so they are not listed, readable by the assistant, counted as changes, or copied into a scored run. The image also sets `PYTHONDONTWRITEBYTECODE=1`.
- Protected: `tests/**`, `**/conftest.py`, `pytest.ini` and `pytest.toml` (also with a leading dot; pytest 9 reads all four), `setup.cfg`, `tox.ini`, `pyproject.toml`, `requirements.*`, `manage.py`, `config/settings.py`. A protected file the candidate adds is already dropped from the staging copy.
- pytest runs as its installed script, not `python -m`, so a file the candidate adds at the root cannot stand in for the test runner. Source code under test can still interfere from inside the test process, as it can with Jest today; this change does not try to close that.

### 6. Run commands per runtime
The Python pattern matches `pytest`, `python`/`python3`, `manage.py test` and `runserver`, and the HTTP tools already listed. The Node pattern stays byte for byte, so no rules version change: no existing report can come out differently.

### 7. The challenge
`config/` (settings, URLs) and one `bookings/` app layered as views → serializers → services → repositories → models, about 25 files. The current user comes from a header, as in the issue tracker. Time comes from a clock the tests set, so nothing depends on today's date. Money is integer cents. Rules that give bugs room: capacity, a per-person seat limit, waitlist order and promotion on cancellation, who may cancel, no booking of past or cancelled events, group discount rounding.

## Risks / Trade-offs

- Everyone must run setup again → the health check already says so; the README says why.
- Image grows and setup downloads Python packages → only once; pinned hashes keep it repeatable.
- A pytest or Django update changes test names or the report → versions are pinned; parser tests use a report captured from a real run.
- Candidates may want `manage.py runserver` with data → `python manage.py serve` starts it with a new, seeded database, as `npm start` does in the Express repos.

## Migration Plan

Merge, then `npm run setup`. Rolling back means reverting and rebuilding the image; attempts on Express challenges are unaffected either way.
