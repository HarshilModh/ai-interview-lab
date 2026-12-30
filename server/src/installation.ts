import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const FILE = ".installation";

/**
 * Which installation started a cloud sandbox, so that two of them can use one account and never
 * remove each other's. It is a random name kept with the rounds, because whoever has the rounds
 * knows which sandboxes are still needed. Made when it is first asked for.
 */
export function installationId(roundsDir: string): string {
  const file = path.join(roundsDir, FILE);
  const read = () => fs.readFileSync(file, "utf8").trim();
  try {
    const id = read();
    if (/^[\w-]{8,64}$/.test(id)) return id;
    fs.rmSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  fs.mkdirSync(roundsDir, { recursive: true });
  const id = randomUUID();
  try {
    fs.writeFileSync(file, id + "\n", { flag: "wx" });
    return id;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    return read(); // another server made it at the same moment
  }
}
