import { createApp } from "./app.js";
import type { Deps } from "./attempts.js";
import { config, listenHost } from "./config.js";
import { rearmDeadlines } from "./finish.js";
import { readPages } from "./pages.js";
import { createServices, readMode, type Mode } from "./services.js";
import { loadTemplates, TemplateError } from "./templates.js";
import { stopServer } from "./stop.js";
import { attachTerminals } from "./terminal.js";
import { Work } from "./work.js";

// How to stop, when a new version replaces this one for example. Until something runs there is nothing to wait for.
let stop = async () => {};
process.once("SIGTERM", () => void stop().catch((e) => console.error("[stop]", e instanceof Error ? e.message : e)).finally(() => process.exit(0)));

let mode: Mode;
let host: string;
let deps: Deps;
try {
  mode = readMode();
  host = listenHost(mode);
  deps = await createServices(mode);
  if (mode === "hosted") {
    deps.work = new Work();
    deps.pages = readPages(config.appDir, config.siteDir, deps.contactEmail) ?? undefined;
    if (!deps.pages && host !== "127.0.0.1") throw new Error("PUBLIC_SERVICE is on, but the page is not built. Run `npm run build -w web`, then start again.");
  }
} catch (e) {
  console.error(`[mode] ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

// Every round template is checked before the server starts: one bad file stops it here,
// with the file and the field named, rather than being skipped.
try {
  deps.templates = loadTemplates(config.templatesDir);
} catch (e) {
  console.error(`[templates] ${e instanceof TemplateError ? e.message : e}`);
  console.error("[templates] fix the file (see docs/templates.md) and start the server again.");
  process.exit(1);
}

// Read before the server answers, so a round started a moment later is never taken for an old one.
const unfinished = (await deps.store.unfinished()).map((r) => r.id);

const server = createApp(deps).listen(config.port, host, () => {
  console.log(`server listening on http://${host}:${config.port} (${mode} mode)`);
  // Sandboxes from an earlier run are stale, unless they hold files of an attempt that goes on.
  deps.sandbox.cleanupOrphans(unfinished).then(
    (n) => n && console.log(`removed ${n} orphaned sandbox(es)`),
    () => {},
  );
  void deps.limits?.tidy();
  // Rounds whose time ran out while the server was stopped are finished now; the others
  // get their timers back.
  rearmDeadlines(deps).catch((e) => console.error("[finish] could not re-arm round deadlines:", e instanceof Error ? e.message : e));
});

const terminals = attachTerminals(server, deps);
deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
deps.closeTerminals = (id, message) => terminals.closeAttempt(id, message);
deps.onSignOut = (signIn) => terminals.closeSignIn(signIn);
if (mode === "hosted") stop = () => stopServer(server, deps, terminals);
