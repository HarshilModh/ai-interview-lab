import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type Router } from "express";
import type { Contact } from "./config.js";

/**
 * The pages of hosted mode: the landing page at / and the app at /app/. In development Vite
 * serves both (web/vite.config.ts), and local mode always runs that way.
 */
export interface Pages {
  /** Every address there is, with its file. What is not in here does not exist. */
  files: Map<string, { file: string; hashed: boolean; /** Sent instead of the file. */ text?: string }>;
  /** The scripts written inside the pages, as the content policy names them. */
  inlineScripts: string[];
}

/** Put in who runs the service. What is not set stays marked as open. It is a setting, because the code is public. */
function withContact(html: string, { name, email }: Contact): string {
  const put = (page: string, gap: string, text: string | undefined) => (text ? page.replaceAll(`<mark class="open">[${gap}]</mark>`, () => text) : page);
  const safe = name?.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return put(put(html, "name of the person responsible", safe), "contact address", email && `<a href="mailto:${email}">${email}</a>`);
}

/**
 * Look once at what there is. A request is only looked up in the result, so no address, however it
 * is written, leads to a file outside the two folders. Links are left out. Null: the app is not built.
 */
export function readPages(appDir: string, siteDir: string, contact: Contact = {}): Pages | null {
  if (!fs.existsSync(path.join(appDir, "index.html"))) return null;
  const files: Pages["files"] = new Map();
  const inlineScripts = new Set<string>();
  // Folder by folder: `recursive` of readdirSync would follow links to other folders.
  const add = (dir: string, at: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) add(file, `${at}${entry.name}/`);
      if (!entry.isFile()) continue;
      const page = entry.name.endsWith(".html") ? fs.readFileSync(file, "utf8") : undefined;
      const filled = page && withContact(page, contact);
      files.set(at + entry.name, { file, hashed: at.startsWith("/app/assets/"), ...(filled !== page ? { text: filled } : {}) });
      if (page === undefined) continue;
      // /terms is terms.html.
      if (dir === siteDir) files.set(at + entry.name.slice(0, -".html".length), files.get(at + entry.name)!);
      for (const [, code] of page.matchAll(/<script>([^]*?)<\/script>/g)) {
        inlineScripts.add(`'sha256-${createHash("sha256").update(code).digest("base64")}'`);
      }
    }
  };
  add(siteDir, "/");
  add(appDir, "/app/");
  for (const at of ["/", "/app/"]) files.set(at, files.get(`${at}index.html`)!);
  return { files, inlineScripts: [...inlineScripts] };
}

/** What every answer tells the browser: run only our own code, and show the page in no other website. */
export function protectingHeaders(publicUrl: string, pages: Pages | undefined): Record<string, string> {
  const { protocol, host } = new URL(publicUrl);
  const encrypted = protocol === "https:";
  const policy = {
    "default-src": "'none'",
    "script-src": ["'self'", ...(pages?.inlineScripts ?? [])].join(" "),
    "worker-src": "'self' blob:",
    // The editor and the terminal set their styles while they run.
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data:",
    "font-src": "'self' data:",
    // The terminal's address is named too, because older browsers do not count it as 'self'.
    "connect-src": `'self' ${encrypted ? "wss" : "ws"}://${host}`,
    "form-action": "'self'",
    "base-uri": "'none'",
    "frame-ancestors": "'none'",
  };
  return {
    "Content-Security-Policy": Object.entries(policy).map(([k, v]) => `${k} ${v}`).join("; "),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...(encrypted ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
  };
}

/** Answers everything outside /api. */
export function servePages({ files }: Pages, publicUrl: string): Router {
  const router = express.Router();
  router.use((req, res, next) => {
    if (/^\/api(\/|$)/i.test(req.path)) return next();
    let found;
    try {
      found = ["GET", "HEAD"].includes(req.method) ? files.get(decodeURIComponent(req.path)) : undefined;
    } catch {
      /* not a readable address: there is nothing there */
    }
    // The sign-in is valid at one address only, so the app opened at another one is sent there.
    if (/^\/app(\/|$)/.test(req.path) && req.headers.host !== new URL(publicUrl).host) return res.redirect(302, `${publicUrl}/app/`);
    if (req.path === "/app") return res.redirect(301, "/app/");
    if (!found) return res.status(404).set("Cache-Control", "no-store").type("text").send("There is nothing at this address.");
    // A hash in the name changes with the content, so such a file never has to be asked for again.
    const keep = found.hashed ? "public, max-age=31536000, immutable" : "no-cache";
    if (found.text !== undefined) return res.set("Cache-Control", keep).type("html").send(found.text);
    res.sendFile(found.file, { dotfiles: "allow", cacheControl: false, headers: { "Cache-Control": keep } }, (e) => e && !res.headersSent && next(e));
  });
  return router;
}
