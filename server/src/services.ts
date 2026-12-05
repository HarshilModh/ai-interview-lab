import type { Deps } from "./attempts.js";
import { configuredAssistant } from "./assistant/select.js";
import { config } from "./config.js";
import { DockerSandbox } from "./sandbox/DockerSandbox.js";
import { FsStore } from "./store/FsStore.js";

/** The implementations used in the local phase. */
export const deps: Deps = {
  sandbox: new DockerSandbox({ image: config.image, label: config.label, containerPrefix: config.containerPrefix, imageVersion: config.imageVersion }),
  store: new FsStore(config.attemptsDir),
  assistant: configuredAssistant(),
};
