import { createApp } from "./app.js";
import type { Deps } from "./attempts.js";
import { config } from "./config.js";
import { rearmDeadlines } from "./finish.js";
import { createServices, readMode, type Mode } from "./services.js";
import { loadTemplates, TemplateError } from "./templates.js";
import { attachTerminals } from "./terminal.js";

let mode: Mode;
let deps: Deps;
try {
  mode = readMode();
  deps = await createServices(mode);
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

const server = createApp(deps).listen(config.port, config.host, () => {
  console.log(`server listening on http://${config.host}:${config.port} (${mode} mode)`);
  // Sandboxes from an earlier run are stale, unless they hold files of an attempt that goes on.
  deps.sandbox.cleanupOrphans(unfinished).then(
    (n) => n && console.log(`removed ${n} orphaned sandbox(es)`),
    () => {},
  );
  // Rounds whose time ran out while the server was stopped are finished now; the others
  // get their timers back.
  rearmDeadlines(deps).catch((e) => console.error("[finish] could not re-arm round deadlines:", e instanceof Error ? e.message : e));
});

const terminals = attachTerminals(server, deps);
deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
deps.onSignOut = (signIn) => terminals.closeSignIn(signIn);
