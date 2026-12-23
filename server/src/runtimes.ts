/**
 * What differs between the languages a challenge can be written in.
 *
 * The dependency fields are mirrored by RUNTIMES in scripts/lib.mjs (setup installs the
 * dependencies, the server checks they are there; both must compute the same lock hash).
 */
export type Runtime = "node" | "python";

export interface RuntimeInfo {
  /** Files in solution/ that decide the installed dependencies, hashed in this order. */
  depsFiles: string[];
  /** Hashed before the files when set, so changing how a runtime installs rebuilds its volumes. */
  hashTag?: string;
  /** Where the dependency volume is mounted (read-only) in the sandbox. */
  depsTarget: string;
  /** Terminal commands that run the tests, the service or a request to it. They count as a run in scoring. */
  runLike: RegExp;
}

/**
 * A Python command counts only where a command can start (the line's start, after `;`, `|`,
 * `&&`, `(` or `do`), so reading `pytest.ini` or `pip show pytest` is not a run.
 */
const PYTHON_RUN = new RegExp(
  String.raw`(?:^|[;&|(\n])\s*` + // where a command starts
    String.raw`(?:(?:\w+=\S*|time|env|exec|nohup|command|do|then|timeout\s+\S+)\s+)*` + // VAR=1, time, env...
    String.raw`(?:[\w.~/-]*/)?` + // /opt/venv/bin/, ./
    "(?:" +
    [
      String.raw`(?:pytest|py\.test|curl|wget|https?|httpie)(?![\w.-])`,
      // python with a script, -c, -m pytest or code on stdin. Of manage.py, only what runs the project.
      String.raw`python[\d.]*\s+(?:-(?![mc]\b)\w+\s+)*(?:-c\b|-m\s+pytest\b|-\s*<<|(?!\S*manage\.py\b)[\w.~/-]+\.py\b)`,
      String.raw`(?:python[\d.]*\s+(?:-(?![mc]\b)\w+\s+)*(?:[\w.~/-]*/)?)?manage\.py\s+(?:serve|runserver|test|testserver|shell)\b`,
    ].join("|") +
    ")",
);

export const RUNTIMES: Record<Runtime, RuntimeInfo> = {
  // Unchanged from before runtimes existed, so existing volumes keep their label.
  node: {
    depsFiles: ["package.json", "package-lock.json"],
    depsTarget: "/workspace/node_modules",
    runLike: /\b(jest|vitest)\b|\bnpm\s+(run\s+)?(test|start|dev)\b|\bnpx\s+(jest|vitest|tsx|ts-node)\b|\b(curl|wget|http|httpie|node|tsx|ts-node)\b/,
  },
  // A virtual environment; the image puts /opt/venv/bin on the terminal's PATH.
  python: { depsFiles: ["requirements.txt"], hashTag: "python-venv-1", depsTarget: "/opt/venv", runLike: PYTHON_RUN },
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
