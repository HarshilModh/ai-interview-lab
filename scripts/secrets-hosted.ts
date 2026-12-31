#!/usr/bin/env -S npx tsx
// `npm run secrets:hosted`: puts the settings of .env.online into AWS's Parameter Store, encrypted,
// where only the server of the public service reads them. Prints names, never values. The first run
// makes the file. Uses the AWS program (`aws`) with your own sign-in.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkOnline, makeOnlineFile, readOnlineFile } from "./online.js";

export const REGION = "us-east-2";
const PATH = "/rehearse";

/** What this needs from AWS. Tests pass a stand-in. */
export interface Parameters {
  all(): Map<string, string>;
  put(name: string, value: string): void;
}

/** Send what is new or different. */
export function sendSettings(send: Map<string, string>, aws: Parameters, log: (line: string) => void): void {
  const there = aws.all();
  for (const [name, value] of send) {
    const state = !there.has(name) ? "new" : there.get(name) === value ? "the same" : "changed";
    if (state !== "the same") aws.put(name, value);
    log(`  ${name.padEnd(30)} ${state}`);
  }
  // The file says what counts, but nothing is deleted without being asked for.
  const extra = [...there.keys()].filter((name) => !send.has(name));
  if (extra.length === 0) return;
  log("\nStill at AWS, but not in .env.online, so the server goes on using them. To remove one:");
  for (const name of extra) log(`  aws ssm delete-parameter --region ${REGION} --name ${PATH}/${name}`);
}

function parameterStore(values: string[]): Parameters {
  const aws = (...args: string[]): string => {
    const r = spawnSync("aws", [...args, "--region", REGION, "--output", "json"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    if (r.error) throw new Error("The AWS program `aws` was not found. Install it: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html");
    if (r.status !== 0) {
      let reason = r.stderr.trim();
      // Not the short ones, which are words like "on".
      for (const v of values.filter((v) => v.length > 6)) reason = reason.replaceAll(v, "***");
      throw new Error(`AWS refused: ${reason}`);
    }
    return r.stdout;
  };
  return {
    all: () => {
      const found = JSON.parse(aws("ssm", "get-parameters-by-path", "--path", PATH, "--with-decryption")) as { Parameters: { Name: string; Value: string }[] };
      return new Map(found.Parameters.map((p) => [p.Name.slice(PATH.length + 1), p.Value]));
    },
    put: (name, value) => {
      // In a file and not in the command, which other programs on this computer can see.
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehearse-setting-"));
      try {
        const file = path.join(dir, "setting.json");
        fs.writeFileSync(file, JSON.stringify({ Name: `${PATH}/${name}`, Value: value, Type: "SecureString", Overwrite: true }), { mode: 0o600 });
        aws("ssm", "put-parameter", "--cli-input-json", `file://${file}`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (makeOnlineFile()) {
      console.log("Made .env.online. Fill in the empty lines (docs/hosting.md says where each value comes from), then run this again.");
    } else {
      const { send, left } = checkOnline(readOnlineFile(), process.env);
      if (left.length > 0) console.log(`Left out, because the public service does not use them: ${left.join(", ")}\n`);
      sendSettings(send, parameterStore([...send.values()]), console.log);
      console.log("\nDone. A server that runs already uses them after `sudo rehearse restart`.");
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
