import { createApp } from "./app.js";
import { config } from "./config.js";
import { deps } from "./services.js";
import { attachTerminals } from "./terminal.js";

const server = createApp(deps).listen(config.port, config.host, () => {
  console.log(`server listening on http://${config.host}:${config.port}`);
  // Containers from an earlier run are stale; active attempts get a new one on next use.
  deps.sandbox.cleanupOrphans().then(
    (n) => n && console.log(`removed ${n} orphaned sandbox(es)`),
    () => {},
  );
});

const terminals = attachTerminals(server, deps);
deps.onAttemptEnd = (id) => terminals.closeAttempt(id);
