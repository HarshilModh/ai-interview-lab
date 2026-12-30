import { workspaceDir, type Deps } from "./attempts.js";
import { configuredAssistant } from "./assistant/select.js";
import { config, maxCloudSandboxes, type Env } from "./config.js";
import { installationId } from "./installation.js";
import { DockerSandbox } from "./sandbox/DockerSandbox.js";
import { FsStore } from "./store/FsStore.js";

/**
 * THE TWO MODES
 *
 * local    everything on this computer: code runs in Docker, rounds are files in attempts/
 * hosted   nothing on the player's computer: code runs in cloud sandboxes
 *
 * The mode decides everything together, here and nowhere else. No other setting chooses a
 * sandbox or a store, so the two can never be mixed.
 */
export type Mode = "local" | "hosted";

/** The mode the server was started in: local unless REHEARSE_MODE says otherwise. Throws for any other value. */
export function readMode(env: Env = process.env): Mode {
  const mode = env.REHEARSE_MODE?.trim() || "local";
  if (mode !== "local" && mode !== "hosted") {
    throw new Error(`REHEARSE_MODE is ${JSON.stringify(mode)}, but it must be "local" or "hosted".`);
  }
  return mode;
}

/**
 * The implementations a mode uses. Async because what belongs to the hosted version only is
 * imported inside its branch, so local mode never loads it.
 */
export async function createServices(mode: Mode, env: Env = process.env): Promise<Deps> {
  if (mode === "hosted") {
    const { E2BSandbox } = await import("./sandbox/E2BSandbox.js");
    // Files for now, in a folder of their own. A database comes with accounts.
    const roundsDir = config.hostedAttemptsDir;
    const store = new FsStore(roundsDir);
    return {
      sandbox: new E2BSandbox({
        apiKey: env.E2B_API_KEY?.trim() || undefined,
        workspaceDir: (id) => workspaceDir(store, id),
        installation: () => installationId(roundsDir),
        maxSandboxes: maxCloudSandboxes(env),
        onUse: ({ attemptId, kind, ...ran }) => store.addCloudUse(attemptId, kind, ran),
      }),
      store,
      // API keys only. A provider that signs in through a program on this computer belongs to local mode.
      assistant: configuredAssistant(),
    };
  }
  return {
    sandbox: new DockerSandbox({ image: config.image, label: config.label, containerPrefix: config.containerPrefix, imageVersion: config.imageVersion }),
    store: new FsStore(config.attemptsDir),
    assistant: configuredAssistant(),
  };
}
