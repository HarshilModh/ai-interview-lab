import { XMLParser, XMLValidator } from "fast-xml-parser";

export interface TestResult {
  /** Full name: describe blocks and test title (Jest), or class name and test name (JUnit), joined by spaces. */
  name: string;
  status: "passed" | "failed";
  /** Failure message, for failed tests. */
  message?: string;
  file?: string;
}

export interface ParsedReport {
  tests: TestResult[];
  /** Test files that could not run at all (for example a compile error). */
  fileErrors: { file: string; message: string }[];
  /** Full names of tests that were skipped. They are not in `tests` and never count towards a score. */
  skipped: string[];
}

const ANSI = /\u001b\[[0-9;]*m/g;

/** Parse the file written by `jest --json`. Returns null when it is not usable. */
export function parseJestJson(text: string, stripPrefix = "/workspace/"): ParsedReport | null {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!json || !Array.isArray(json.testResults)) return null;
  const tests: TestResult[] = [];
  const fileErrors: ParsedReport["fileErrors"] = [];
  const skipped: string[] = [];
  for (const file of json.testResults) {
    const name = String(file.name ?? "").replace(stripPrefix, "");
    const assertions = Array.isArray(file.assertionResults) ? file.assertionResults : [];
    if (assertions.length === 0 && file.status === "failed") {
      fileErrors.push({ file: name, message: String(file.message ?? "").replace(ANSI, "") });
      continue;
    }
    for (const a of assertions) {
      if (a.status !== "passed" && a.status !== "failed") {
        skipped.push(a.fullName); // skipped, todo
        continue;
      }
      tests.push({
        name: a.fullName,
        status: a.status,
        file: name,
        ...(a.status === "failed"
          ? { message: (a.failureMessages ?? []).join("\n").replace(ANSI, "").replaceAll(stripPrefix, "") }
          : {}),
      });
    }
  }
  return { tests, fileErrors, skipped };
}

// The report is written inside the sandbox, by a process running the candidate's code.
// So entities are not processed (a report could declare its own), and values stay text.
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  cdataPropName: "#cdata",
  isArray: (name) => ["testsuite", "testcase", "failure", "error"].includes(name),
});

const XML_CHARS: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** The five characters every XML file escapes, and numbered characters. Nothing a file declares itself. */
function unescapeXml(text: string): string {
  return text.replace(/&(?:(lt|gt|amp|quot|apos)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (whole, name, dec, hex) => {
    if (name) return XML_CHARS[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Colour codes as pytest writes them: XML cannot hold the escape character, so it is spelled out. */
const XML_ANSI = /#x1B\[[0-9;]*m/g;

/** What a report says about where a test is and what it is called. */
type NamesOf = (attr: (name: string) => string) => { suite: string; title: string; file: string };

/**
 * Parse a JUnit XML report, as pytest writes it. Returns null when it is not usable.
 *
 * A test's file comes from the `file` attribute, which pytest only writes with
 * `-o junit_family=xunit1`.
 */
export function parseJunitXml(text: string, stripPrefix = "/workspace/"): ParsedReport | null {
  return readJunit(text, stripPrefix, (attr) => ({
    suite: attr("classname"),
    title: attr("name"),
    file: attr("file").replace(stripPrefix, ""),
  }));
}

/**
 * Parse the report of JUnit's own console runner (Java). It names no file, so that comes
 * from the class name, where Maven's folder layout puts it; a nested class is in the file
 * of the class around it. Method names lose their `()`. The runner lists tests in no
 * useful order, so they are sorted by name.
 */
export function parseJavaXml(text: string, stripPrefix = "/workspace/"): ParsedReport | null {
  const report = readJunit(text, stripPrefix, (attr) => {
    const suite = attr("classname");
    return {
      suite,
      title: attr("name").replace(/\(\)$/, ""),
      file: `src/test/java/${suite.replace(/\$.*$/, "").replaceAll(".", "/")}.java`,
    };
  });
  report?.tests.sort((a, b) => (a.name < b.name ? -1 : 1));
  return report;
}

function readJunit(text: string, stripPrefix: string, namesOf: NamesOf): ParsedReport | null {
  let root: any;
  try {
    // The parser itself accepts a report that was cut short; the validator does not.
    if (XMLValidator.validate(text) !== true) return null;
    root = xml.parse(text);
  } catch {
    return null;
  }
  const suites = root.testsuites !== undefined ? (root.testsuites.testsuite ?? []) : root.testsuite;
  if (!Array.isArray(suites)) return null;

  const attr = (node: any, name: string) => unescapeXml(String(node[`@${name}`] ?? ""));
  /** What a failure or error says: its text (the traceback), or its one-line message when it has none. */
  const says = (problem: any): string => {
    const body = typeof problem === "string" ? problem : String(problem["#text"] ?? "");
    // Text in CDATA sections is as it is meant, so it is not unescaped. (One "]]>" makes two sections.)
    const plain = [problem["#cdata"] ?? []].flat().join("");
    const raw = plain.trim() ? plain : body.trim() ? unescapeXml(body) : attr(problem, "message");
    return raw.replace(ANSI, "").replace(XML_ANSI, "").replaceAll(stripPrefix, "");
  };

  const tests = new Map<string, TestResult>();
  const fileErrors: ParsedReport["fileErrors"] = [];
  const skipped: string[] = [];
  for (const c of suites.flatMap((s: any) => s.testcase ?? [])) {
    const { suite, title, file } = namesOf((name) => attr(c, name));
    const problems: any[] = [...(c.failure ?? []), ...(c.error ?? [])];
    const message = problems.map(says).join("\n");
    // pytest reports a file it could not import as a test with no class name, and its
    // own crash as the test "pytest internal". Either way part of the suite did not run.
    if (problems.length > 0 && (suite === "" || (suite === "pytest" && title === "internal"))) {
      fileErrors.push({ file: file || title, message });
      continue;
    }
    const name = `${suite} ${title}`.trim();
    if (problems.length === 0 && c.skipped !== undefined) {
      skipped.push(name);
      continue;
    }
    // A test that fails and then also fails to clean up is listed twice.
    const seen = tests.get(name);
    if (problems.length > 0) {
      tests.set(name, { name, status: "failed", file, message: seen?.message ? `${seen.message}\n${message}` : message });
    } else if (!seen) {
      tests.set(name, { name, status: "passed", file });
    }
  }
  return { tests: [...tests.values()], fileErrors, skipped };
}

export const reportParsers = { "jest-json": parseJestJson, "junit-xml": parseJunitXml, "junit-java": parseJavaXml } as const;
export type ReportParser = keyof typeof reportParsers;
