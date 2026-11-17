import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Ports can be overridden so a second instance can run beside the first.
const apiPort = process.env.API_PORT ?? "4310";
const webPort = Number(process.env.WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    // ws: the terminal is a WebSocket under /api.
    proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, ws: true } },
  },
});
