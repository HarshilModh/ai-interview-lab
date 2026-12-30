// `npm run dev` and `npm run dev:hosted`: starts the server and the web app in one of the two modes.
// A script instead of `REHEARSE_MODE=... command` in package.json, which does not work on Windows.
// Setting the mode here also means a line in .env cannot change what the two commands do.
import concurrently from "concurrently";

process.env.REHEARSE_MODE = process.argv[2] ?? "local";

concurrently(
  [
    { command: "npm run dev -w server", name: "server", prefixColor: "blue" },
    { command: "npm run dev -w web", name: "web", prefixColor: "green" },
  ],
  { killOthersOn: ["success", "failure"] },
).result.catch(() => process.exit(1));
