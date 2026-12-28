import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Ports can be overridden so a second instance can run beside the first.
const apiPort = process.env.API_PORT ?? "4310";
const webPort = Number(process.env.WEB_PORT ?? 5173);

/** The landing page: plain static files, also deployable on their own. */
const SITE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/**
 * One address for everything: the landing page at /, the app at /app/ and the
 * API at /api. Requests outside /app and /api are answered from site/ when a
 * file exists there; anything else falls through to Vite.
 */
function landingPage(): Plugin {
  return {
    name: "rehearse-landing-page",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "/").split("?")[0].split("#")[0];
        if (url === "/app") {
          res.writeHead(301, { Location: "/app/" });
          res.end();
          return;
        }
        if (url.startsWith("/app/") || url.startsWith("/api") || url.startsWith("/@") || url.startsWith("/node_modules/")) return next();
        let rel: string;
        try {
          rel = decodeURIComponent(url === "/" ? "/index.html" : url);
        } catch {
          return next();
        }
        const file = path.resolve(SITE_DIR, "." + rel);
        if (!file.startsWith(SITE_DIR + path.sep)) return next(); // nothing outside site/
        const type = TYPES[path.extname(file)];
        if (!type || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  // The app lives under /app/ so the landing page can own the root.
  base: "/app/",
  plugins: [landingPage(), react()],
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    // ws: the terminal is a WebSocket under /api.
    proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, ws: true } },
  },
});
