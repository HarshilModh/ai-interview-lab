import { SandboxError, type Sandbox, type Todo } from "./Sandbox.js";

const todo: Todo = {
  title: "Hosted mode is not ready",
  message: "Hosted mode has no cloud sandbox yet, so rounds cannot be played in it. Use `npm run dev` to play on this computer.",
  short: "Hosted mode has no cloud sandbox yet. Use `npm run dev` to play on this computer",
};

const refuse = async (): Promise<never> => {
  throw new SandboxError("Hosted mode has no cloud sandbox yet.");
};

/** Hosted mode's sandbox until the cloud one is connected: it says so, and runs nothing anywhere. */
export const notConnected: Sandbox = {
  available: async () => ({ engine: false, image: "missing", todo }),
  setupTodo: todo,
  depsReady: async () => false,
  start: refuse,
  ensure: refuse,
  exec: refuse,
  runOnce: refuse,
  openShell: refuse,
  push: refuse,
  pull: refuse,
  stop: async () => {},
  status: async () => "missing",
  cleanupOrphans: async () => 0,
};
