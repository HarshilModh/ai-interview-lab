import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Accounts } from "../src/accounts/gate.js";
import { createApp } from "../src/app.js";
import { config } from "../src/config.js";
import { protectingHeaders, readPages } from "../src/pages.js";
import { noAssistant, stubSandbox } from "./helpers.js";

const SECRET = "BUG-DEFINITION";
const INLINE = `document.title = "x";`;
const HASH = `'sha256-${createHash("sha256").update(INLINE).digest("base64")}'`;
const PUBLIC = "https://rehearse.example";
let root: string, server: http.Server;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-pages-")));
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  put("web/dist/index.html", `<script>${INLINE}</script><p>the app</p>`);
  put("web/dist/assets/main-AbCd1234.js", "the code");
  put("site/index.html", "<p>the landing page</p>");
  put("site/terms.html", "<p>the terms</p>");
  put("site/fonts/a b.woff2", "a font");
  put("site/.hidden", SECRET);
  for (const f of [".env", "challenges/one/bugs/b.json", "server/src/index.ts", "web/package.json"]) put(f, SECRET);
  fs.symlinkSync(path.join(root, ".env"), path.join(root, "site/link.txt"));
  fs.symlinkSync(path.join(root, "challenges"), path.join(root, "site/linked"));
  const accounts: Accounts = { publicUrl: PUBLIC, handle: async () => {}, whoIs: async () => null, remove: async () => [] };
  const pages = readPages(path.join(root, "web/dist"), path.join(root, "site"))!;
  server = createApp({ sandbox: stubSandbox(), store: {} as any, assistant: noAssistant(), accounts, pages }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
});
afterAll(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** The address is sent exactly as written: `fetch` would tidy it up first. */
const get = (target: string, { host = "rehearse.example", method = "GET", ...headers }: Record<string, string> = {}) =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, path: target, method, headers: { host, ...headers } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text }));
    });
    req.on("error", reject).end();
  });

describe("who runs the service", () => {
  const site = config.siteDir;
  const text = (at: string, contact?: { name?: string; email?: string }) => {
    const { file, text } = readPages(path.join(root, "web/dist"), site, contact)!.files.get(at)!;
    return text ?? fs.readFileSync(file, "utf8");
  };
  it("is put into the terms and the privacy policy, and nothing stays open", () => {
    for (const at of ["/terms", "/terms.html", "/privacy", "/privacy.html"]) {
      const page = text(at, { name: "A <b> & $& C", email: "me@example.com" });
      expect(page).not.toContain('class="open"');
      expect(page).toContain("A &#60;b&#62; &#38; $&#38; C");
      expect(page).toContain('<a href="mailto:me@example.com">me@example.com</a>');
    }
  });
  it("what is not set stays marked", () => {
    expect(text("/terms")).toContain("[contact address]");
    const some = text("/terms", { email: "me@example.com" });
    expect(some).toContain("[name of the person responsible]");
    expect(some).not.toContain("[contact address]");
  });
});

describe("the pages of hosted mode", () => {
  it("serves the landing page, the app and their files, with the type of each", async () => {
    for (const [target, text, type] of [
      ["/", "the landing page", "text/html"], ["/index.html", "the landing page", "text/html"], ["/?from=somewhere", "the landing page", "text/html"],
      ["/terms", "the terms", "text/html"], ["/terms.html", "the terms", "text/html"],
      ["/app/", "the app", "text/html"], ["/app/?signin=failed", "the app", "text/html"],
      ["/app/assets/main-AbCd1234.js", "the code", "javascript"], ["/fonts/a%20b.woff2", "a font", "font/woff2"],
    ]) {
      const r = await get(target);
      expect([target, r.status, r.text.includes(text), r.headers["content-type"]?.includes(type)]).toEqual([target, 200, true, true]);
    }
    expect((await get("/app")).headers.location).toBe("/app/");
  });

  it("only files with a hash in the name are kept by the browser; the others are asked for again", async () => {
    const keep = "public, max-age=31536000, immutable";
    expect((await get("/app/assets/main-AbCd1234.js")).headers["cache-control"]).toBe(keep);
    for (const target of ["/", "/app/", "/fonts/a%20b.woff2"]) expect((await get(target)).headers["cache-control"]).toBe("no-cache");
    const { etag } = (await get("/app/")).headers;
    expect((await get("/app/", { "if-none-match": etag! })).status).toBe(304);
    expect((await get("/app/assets/gone-AbCd1234.js")).headers["cache-control"], "a missing file may come back").toBe("no-store");
    expect((await get("/api/me")).headers["cache-control"]).toBe("no-store");
  });

  it("no other file of the project is served, however the address is written", async () => {
    const files = [".env", "challenges/one/bugs/b.json", "server/src/index.ts", "web/package.json"];
    const ways = files.flatMap((f) => [
      `/${f}`, `/app/${f}`, `/../${f}`, `/app/../../${f}`, `/app/assets/../../../../${f}`, `/%2e%2e/${f}`, `/..%2f${f}`, `/app/..%2f..%2f..%2f${f}`,
      `/..%5c${f}`, `/%252e%252e/${f}`, `//${f}`, `/./${f}`, `/fonts/..%2f..%2f${f}`, `${root}/${f}`, `/${encodeURIComponent(path.join(root, f))}`, `/@fs${root}/${f}`,
    ]);
    for (const target of [...ways, "/link.txt", "/linked/one/bugs/b.json", "/.hidden", "/%", "/%c0%ae%c0%ae/.env", "/app/index.html%00.js", "/fonts", "/fonts/", "/terms/", "/app/terms"]) {
      const r = await get(target);
      expect([target, r.status, r.text.includes(SECRET)]).toEqual([target, 404, false]);
    }
    expect((await get("/", { method: "POST" })).status).toBe(404);
  });

  it("the app opened at another address is sent to the right one, and unknown hosts are refused", async () => {
    const r = await get("/app/", { host: "127.0.0.1:4310" });
    expect([r.status, r.headers.location]).toEqual([302, `${PUBLIC}/app/`]);
    expect((await get("/", { host: "evil.example" })).status).toBe(403);
  });

  it("says that it is alive without a sign-in and without the database", async () => {
    // The store above has no functions at all.
    expect(await get("/api/health/live")).toMatchObject({ status: 200, text: `{"ok":true}` });
    expect((await get("/api/health")).status).toBe(401);
  });
});

describe("the headers that protect the page", () => {
  it("are on every answer, also on refusals", async () => {
    for (const [target, o] of [["/", {}], ["/app/", {}], ["/nothing", {}], ["/api/challenges", {}], ["/api/health/live", {}], ["/", { host: "evil.example" }]] as const) {
      const { headers } = await get(target, o);
      expect(headers["content-security-policy"], target).toContain("default-src 'none'");
      expect(headers).toMatchObject({
        "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "strict-transport-security": "max-age=31536000",
      });
    }
  });

  it("allow only our own scripts, by name also those inside the pages, and no other website around the page", async () => {
    const policy = Object.fromEntries((await get("/app/")).headers["content-security-policy"]!.toString().split("; ").map((d) => [d.split(" ")[0], d.slice(d.indexOf(" ") + 1)]));
    expect(policy["script-src"]).toBe(`'self' ${HASH}`);
    expect(policy["frame-ancestors"]).toBe("'none'");
    expect(policy["connect-src"]).toBe("'self' wss://rehearse.example");
    expect(JSON.stringify(policy)).not.toMatch(/unsafe-eval|\*|https?:/);
  });

  it("do not ask for encryption where there is none", () => {
    const h = protectingHeaders("http://localhost:5173", undefined);
    expect(h).not.toHaveProperty("Strict-Transport-Security");
    expect(h["Content-Security-Policy"]).toContain("ws://localhost:5173");
  });

  it("cover every script that is really inside the pages", () => {
    // Read as text, so a script written in a way that readPages does not see is noticed here.
    const html = [...fs.readdirSync(config.siteDir).filter((f) => f.endsWith(".html")).map((f) => `site/${f}`), "web/index.html"].map((f) => fs.readFileSync(path.join(path.dirname(config.siteDir), f), "utf8")).join("\n");
    const inline = [...html.matchAll(/<script\b([^>]*)>/gi)].filter(([, attributes]) => !/\bsrc=/.test(attributes));
    expect(inline.length).toBeGreaterThan(0);
    expect(inline.map(([tag]) => tag)).toEqual(inline.map(() => "<script>"));
    expect(html).not.toMatch(/\son(click|load|error|input|submit)=/i);
  });
});

it("without a build there are no pages", () => {
  expect(readPages(path.join(root, "nowhere"), path.join(root, "site"))).toBeNull();
});
