import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseJunitXml } from "../src/reportParsers.js";
import { computeScore } from "../src/score.js";

// Both files were written by pytest 9.2 in the sandbox, with `-o junit_family=xunit1`.
const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, "fixtures/junit", name), "utf8");
const suite = (cases: string, before = "") => `<?xml version="1.0"?>${before}<testsuites><testsuite name="pytest">${cases}</testsuite></testsuites>`;

describe("parseJunitXml on a real pytest report", () => {
  const report = parseJunitXml(fixture("results.xml"))!;
  const find = (name: string) => report.tests.find((t) => t.name === name);

  it("names a test by its class name and test name, with its file", () => {
    expect(find("tests.test_shop test_empty_basket_costs_nothing")).toEqual({
      name: "tests.test_shop test_empty_basket_costs_nothing", status: "passed", file: "tests/test_shop.py",
    });
    expect(find("tests.test_shop test_each_price[2]")?.status).toBe("passed");
    expect(report.fileErrors).toEqual([]);
  });

  it("a failed assertion is a failed test with its traceback, unescaped and without the workspace path", () => {
    const t = find("tests.test_shop test_total_adds_prices")!;
    expect(t.status).toBe("failed");
    expect(t.message).toContain(`>       assert total([2, 3]) == 5, 'a <b> & "c"'`);
    expect(t.message).toContain("tests/test_shop.py:10: AssertionError");
    for (const r of report.tests) expect(r.message ?? "").not.toMatch(/\/workspace\/|&(lt|gt|amp|quot);/);
  });

  it("a fixture that fails, before or after the test, fails the test", () => {
    expect(find("tests.test_shop.TestRefunds test_needs_fixture")).toMatchObject({ status: "failed", message: expect.stringContaining("no database") });
    expect(find("tests.test_shop.TestRefunds test_teardown")).toMatchObject({ status: "failed", message: expect.stringContaining("cleanup failed") });
  });

  it("a test listed twice (failed, then failed to clean up) is one failed test with both messages", () => {
    const twice = report.tests.filter((t) => t.name === "tests.test_shop.TestRefunds test_fails_and_teardown");
    expect(twice).toHaveLength(1);
    expect(twice[0].message).toMatch(/assert 1 == 2[\s\S]*cleanup failed/);
  });

  it("leaves skipped and expected-to-fail tests out of the results", () => {
    expect(report.skipped).toEqual(["tests.test_shop test_later", "tests.test_shop test_known_problem"]);
    expect(report.tests).toHaveLength(8);
  });

  it("removes colour codes, which pytest spells out", () => {
    const { message } = find("tests.test_shop.TestRefunds test_colour")!;
    expect(message).toContain("ValueError: red");
    expect(message).not.toContain("#x1B");
  });

  it("scores like any other report", () => {
    const targets = ["tests.test_shop test_empty_basket_costs_nothing", "tests.test_shop test_total_adds_prices", "tests.test_shop test_later"];
    expect(computeScore(targets, report.tests)).toMatchObject({ passed: 1, total: 3 });
  });
});

describe("parseJunitXml on files that could not run", () => {
  it("reports a test file that cannot be imported or compiled, by name", () => {
    const r = parseJunitXml(fixture("collection-errors.xml"))!;
    expect(r.tests).toEqual([]);
    expect(r.fileErrors.map((f) => f.file)).toEqual(["tests/test_import.py", "tests/test_syntax.py"]);
    expect(r.fileErrors[0].message).toContain("cannot import name 'nothing_like_this' from 'shop' (shop.py)");
    expect(r.fileErrors[1].message).toContain("SyntaxError: invalid syntax");
  });

  it("a crash of pytest itself is not a test result", () => {
    const r = parseJunitXml(suite(`<testcase classname="a" name="b"/><testcase classname="pytest" name="internal"><error message="internal error">boom</error></testcase>`))!;
    expect(r.fileErrors).toEqual([{ file: "internal", message: "boom" }]);
    expect(r.tests).toHaveLength(1);
  });
});

describe("parseJunitXml on hostile or broken input", () => {
  it("does not expand an entity the report declares", () => {
    const r = parseJunitXml(suite(`<testcase classname="a" name="b"><failure message="&boom;">&boom; &amp;lt;</failure></testcase>`, `<!DOCTYPE x [<!ENTITY boom "EXPANDED">]>`));
    expect(r!.tests[0].message).toBe("&boom; &lt;"); // and unescapes once only
  });

  it("refuses a report that points an entity at a file", () => {
    const text = suite(`<testcase classname="a" name="&f;"/>`, `<!DOCTYPE x [<!ENTITY f SYSTEM "file:///etc/passwd">]>`);
    expect(parseJunitXml(text)).toBeNull();
  });

  it("is null for a report that is empty, cut short, or something else", () => {
    const whole = fixture("results.xml");
    for (const text of ["", "hello", "{}", "<html><body/></html>", whole.slice(0, whole.length / 2)]) expect(parseJunitXml(text), text.slice(0, 20)).toBeNull();
  });

  it("accepts a report with no tests, and a lone suite", () => {
    expect(parseJunitXml("<testsuites/>")).toEqual({ tests: [], fileErrors: [], skipped: [] });
    expect(parseJunitXml(`<testsuite><testcase classname="a" name="b"/></testsuite>`)!.tests).toHaveLength(1);
  });

  it("uses the one-line message when there is no traceback", () => {
    expect(parseJunitXml(suite(`<testcase classname="a" name="b"><failure message="no &#x41;"/></testcase>`))!.tests[0].message).toBe("no A");
  });
});
