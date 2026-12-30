import { FLAW_KINDS, type FlawKind } from "./assistant/fallible.js";

/**
 * What differs between the languages a challenge can be written in.
 *
 * The dependency fields are mirrored by RUNTIMES in scripts/lib.mjs (setup installs the
 * dependencies, the server checks they are there; both must compute the same lock hash).
 */
export type Runtime = "node" | "python" | "java";

export interface RuntimeInfo {
  /** Files in solution/ that decide the installed dependencies, hashed in this order. */
  depsFiles: string[];
  /** Hashed before the files when set, so changing how a runtime installs rebuilds its volumes. */
  hashTag?: string;
  /** Where the dependency volume is mounted (read-only) in the sandbox. */
  depsTarget: string;
  /** Terminal commands that run the tests, the service or a request to it. They count as a run in scoring. */
  runLike: RegExp;
  /** Kinds of flaw a fallible assistant may be asked for: only ones that can occur in the language. */
  flawKinds: readonly FlawKind[];
}

/** For languages whose services have no asynchronous calls to forget to wait for. */
const WITHOUT_AWAIT = FLAW_KINDS.filter((k) => k !== "missing-await");

/**
 * Matches any of these only where a command can start (the line's start, after `;`, `|`,
 * `&&`, `(` or `do`), so reading `pytest.ini` or `pip show pytest` is not a run.
 */
const whereCommandsStart = (...commands: string[]) =>
  new RegExp(
    String.raw`(?:^|[;&|(\n])\s*` + // where a command starts
      String.raw`(?:(?:\w+=\S*|time|env|exec|nohup|command|do|then|timeout\s+\S+)\s+)*` + // VAR=1, time, env...
      String.raw`(?:[\w.~/-]*/)?` + // /opt/venv/bin/, ./
      `(?:${commands.join("|")})`,
  );

const PYTHON_RUN = whereCommandsStart(
  String.raw`(?:pytest|py\.test|curl|wget|https?|httpie)(?![\w.-])`,
  // python with a script, -c, -m pytest or code on stdin. Of manage.py, only what runs the project.
  String.raw`python[\d.]*\s+(?:-(?![mc]\b)\w+\s+)*(?:-c\b|-m\s+pytest\b|-\s*<<|(?!\S*manage\.py\b)[\w.~/-]+\.py\b)`,
  String.raw`(?:python[\d.]*\s+(?:-(?![mc]\b)\w+\s+)*(?:[\w.~/-]*/)?)?manage\.py\s+(?:serve|runserver|test|testserver|shell)\b`,
);

/** The rest of one command, up to the next one. */
const REST = String.raw`[^;&|\n]*`;
const JAVA_RUN = whereCommandsStart(
  String.raw`(?:curl|wget|https?|httpie)(?![\w.-])`,
  String.raw`java\s(?:${REST}\s)?-jar\s`,
  String.raw`mvnw?\s(?=(?:${REST}\s)?spring-boot:run(?![\w.:-]))`,
  // Goals that run the tests, unless the command says to skip them.
  String.raw`mvnw?\s(?!${REST}-D(?:skipTests|maven\.test\.skip)(?!=false))(?=(?:${REST}\s)?(?:test|verify|package|install)(?![\w.:=/-]))`,
);

export const RUNTIMES: Record<Runtime, RuntimeInfo> = {
  // Unchanged from before runtimes existed, so existing volumes keep their label.
  node: {
    depsFiles: ["package.json", "package-lock.json"],
    depsTarget: "/workspace/node_modules",
    runLike: /\b(jest|vitest)\b|\bnpm\s+(run\s+)?(test|start|dev)\b|\bnpx\s+(jest|vitest|tsx|ts-node)\b|\b(curl|wget|http|httpie|node|tsx|ts-node)\b/,
    flawKinds: FLAW_KINDS,
  },
  // A virtual environment; the image puts /opt/venv/bin on the terminal's PATH.
  python: { depsFiles: ["requirements.txt"], hashTag: "python-venv-1", depsTarget: "/opt/venv", runLike: PYTHON_RUN, flawKinds: WITHOUT_AWAIT },
  // A Maven repository, and the test classpath that scored runs use.
  java: { depsFiles: ["pom.xml"], hashTag: "java-m2-1", depsTarget: "/opt/m2", runLike: JAVA_RUN, flawKinds: WITHOUT_AWAIT },
};

/** A challenge's runtime: `node` when it declares none. */
export function parseRuntime(value: unknown, challengeId: string): Runtime {
  if (value === undefined) return "node";
  if (typeof value === "string" && Object.hasOwn(RUNTIMES, value)) return value as Runtime;
  throw new Error(`challenge ${challengeId}: unknown runtime ${JSON.stringify(value)} (expected one of ${Object.keys(RUNTIMES).join(", ")})`);
}

/** Does this log event run the code from the terminal? Attempts without a known runtime are Node ones. */
export const isRunCommand = (e: { type: string; data: Record<string, unknown> }, runtime: Runtime = "node"): boolean =>
  e.type === "terminal-cmd" && RUNTIMES[runtime].runLike.test(String(e.data.command ?? ""));
