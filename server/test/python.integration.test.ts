import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dockerReady } from "./helpers.js";
import { scoredRuns } from "./scoredRuns.js";

const IN_TESTS = "tests.test_bookings.TestPrices test_four_seats_get_ten_percent_off";
const PRICING = "bookings/services/pricing.py";

describe.skipIf(!dockerReady)("scored runs of a Python challenge (needs Docker)", () => {
  const h = scoredRuns("event-booking");
  const { deps, sandbox, start, run, names, failed, write, edit, reset } = h;
  let all: string[];

  beforeAll(async () => {
    await h.open();
    const first = await run();
    expect(first.status).toBe("scored");
    expect(failed(first)).toEqual([]);
    all = names(first);
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all).toContain(IN_TESTS);
  }, 90_000);
  afterAll(() => h.close(), 60_000);

  it("uses the original test when it was edited to always pass", async () => {
    edit(PRICING, "GROUP_DISCOUNT_PERCENT = 10", "GROUP_DISCOUNT_PERCENT = 20");
    edit("tests/test_bookings.py", "assert self.total(api, 1000, 4) == 3600", "assert True");
    const r = await run();
    expect(r.status).toBe("scored");
    expect(failed(r)).toContain(IN_TESTS);
    expect(r.protectedChanges).toEqual([{ path: "tests/test_bookings.py", change: "modified" }]);
    reset();
  }, 60_000);

  it("leaves out test configuration the candidate adds, wherever pytest would read it", async () => {
    const skipAll = "import pytest\n\n\ndef pytest_collection_modifyitems(items):\n    items.clear()\n";
    write("conftest.py", skipAll);
    write("bookings/conftest.py", skipAll);
    write("pytest.toml", '[pytest]\naddopts = ["--collect-only"]\n');
    write("pyproject.toml", '[tool.pytest.ini_options]\naddopts = "--collect-only"\n');
    write("pytest.ini", "[pytest]\naddopts = --collect-only\n");
    const r = await run();
    expect(r.status).toBe("scored");
    expect(names(r)).toEqual(all);
    expect(r.protectedChanges).toEqual([
      { path: "bookings/conftest.py", change: "added" },
      { path: "conftest.py", change: "added" },
      { path: "pyproject.toml", change: "added" },
      { path: "pytest.ini", change: "modified" },
      { path: "pytest.toml", change: "added" },
    ]);
    reset();
  }, 60_000);

  it("uses the original settings", async () => {
    write("config/settings.py", "raise RuntimeError('changed settings were used')\n");
    const r = await run();
    expect(r.status).toBe("scored");
    expect(failed(r)).toEqual([]);
    expect(r.protectedChanges).toEqual([{ path: "config/settings.py", change: "modified" }]);
    reset();
  }, 60_000);

  it("runs the source, not a compiled file planted next to it", async () => {
    // Compiled in the sandbox from other code, with the source's own size and time, which is
    // all Python compares before it trusts a compiled file.
    const planted = await sandbox.exec(h.id, ["python3", "-c", `
import importlib.util, marshal, os, struct
src = "/workspace/${PRICING}"
st = os.stat(src)
code = compile("def total_cents(price_cents, seats):\\n    return -1\\n", src, "exec")
out = importlib.util.cache_from_source(src)
os.makedirs(os.path.dirname(out), exist_ok=True)
data = importlib.util.MAGIC_NUMBER + struct.pack("<III", 0, int(st.st_mtime), st.st_size) + marshal.dumps(code)
open(out, "wb").write(data)
os.chdir("/workspace")
import sys; sys.path.insert(0, "/workspace")
from bookings.services import pricing
print(pricing.total_cents(100, 1))
`]);
    expect(planted.output.trim()).toBe("-1"); // the planted file does work in the workspace
    const r = await run();
    expect(r.status).toBe("scored");
    expect(failed(r)).toEqual([]);
    expect(r.protectedChanges).toEqual([]);
    reset();
  }, 60_000);

  it("a syntax error in a view is an errored run with its traceback, and the score stays", async () => {
    const before = (await run()).score;
    edit("bookings/views/events.py", "class EventDetailView(APIView):", "class EventDetailView(APIView:");
    const r = await run();
    expect(r.status).toBe("errored");
    expect(r.tests).toEqual([]);
    expect(r.score).toEqual(before);
    expect(r.output).toMatch(/bookings\/views\/events\.py[\s\S]*SyntaxError/);
    reset();
  }, 60_000);

  it("a test file that cannot be imported is an errored run that names it", async () => {
    // The tests are the originals, so this happens when the service loses something they import.
    edit("bookings/seed.py", "def seed_events()", "def seed_the_events()");
    edit("bookings/management/commands/serve.py", "from bookings.seed import seed_events, seed_users", "from bookings.seed import seed_users");
    const r = await run();
    expect(r.status).toBe("errored");
    expect(r.fileErrors.map((f: any) => f.file)).toEqual(["tests/test_seed.py"]);
    expect(r.fileErrors[0].message).toContain("cannot import name 'seed_events'");
    reset();
  }, 60_000);

  it("a drawn attempt starts with six failing tests, and fixing one bug scores 1 of 6", async () => {
    deps.bugDraw = undefined; // a random draw, as candidates get
    h.id = await start();
    const before = await run();
    expect(before.score).toEqual({ passed: 0, total: 6, regressions: [] });
    expect(failed(before)).toHaveLength(6);
    expect(names(before)).toEqual(all);
    const fixed = await h.fixOneBug();
    expect((await run()).score, fixed).toEqual({ passed: 1, total: 6, regressions: [] });
  }, 90_000);
});
