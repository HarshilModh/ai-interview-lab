export interface TestResult {
  /** Full name: describe blocks and test title joined by spaces. */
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
  for (const file of json.testResults) {
    const name = String(file.name ?? "").replace(stripPrefix, "");
    const assertions = Array.isArray(file.assertionResults) ? file.assertionResults : [];
    if (assertions.length === 0 && file.status === "failed") {
      fileErrors.push({ file: name, message: String(file.message ?? "").replace(ANSI, "") });
      continue;
    }
    for (const a of assertions) {
      if (a.status !== "passed" && a.status !== "failed") continue; // skipped, todo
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
  return { tests, fileErrors };
}

export const reportParsers = { "jest-json": parseJestJson } as const;
