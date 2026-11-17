#!/usr/bin/env node
// node-pty's prebuilt "spawn-helper" for macOS is published without its
// execute bit, which makes every terminal fail with "posix_spawnp failed".
// Restore the bit after each install. Does nothing on other platforms.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prebuilds = path.join(root, "node_modules", "node-pty", "prebuilds");
try {
  for (const dir of fs.readdirSync(prebuilds)) {
    const helper = path.join(prebuilds, dir, "spawn-helper");
    if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
  }
} catch {
  /* node-pty not installed (yet) or built from source: nothing to fix */
}
