import { createApp } from "./app.js";
import { config } from "./config.js";
import { rearmDeadlines } from "./finish.js";
import { deps } from "./services.js";
import { loadTemplates, TemplateError } from "./templates.js";
import { attachTerminals } from "./terminal.js";

// Every round template is checked before the server starts: one bad file stops it here,
// with the file and the field named, rather than being skipped.
try {
  deps.templates = loadTemplates(config.templatesDir);
} catch (e) {
  console.error(`[templates] ${e instanceof TemplateError ? e.message : e}`);
  console.error("[templates] fix the file (see docs/templates.md) and start the server again.");
  process.exit(1);
}

const server = createApp(deps).listen(config.port, config.host, () => {
  console.log(`server listening on http://${config.host}:${config.port}`);
  // Containers from an earlier run are stale; active attempts get a new one on next use.
  deps.sandbox.cleanupOrphans().then(
    (n) => n && console.log(`removed ${n} orphaned sandbox(es)`),
    () => {},
  );
  // Rounds whose time ran out while the server was stopped are finished now; the others
  // get their timers back.
  rearmDeadlines(deps).catch((e) => console.error("[finish] could not re-arm round deadlines:", e instanceof Error ? e.message : e));
});

const terminals = attachTerminals(server, deps);
deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
