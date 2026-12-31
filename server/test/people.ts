import { vi } from "vitest";

export const URL_ = "http://localhost:5173";
export const TOKEN = "gho_access-key-of-the-person";
export type AtGitHub = { id: number; email: string; verified: boolean; name?: string };

/** GitHub's servers. `who.github` is the person who signs in next. Requests to this computer go through, and to `more`. */
export function standIn(who: { github: AtGitHub }, more = /^$/) {
  const real = globalThis.fetch;
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    const g = who.github;
    if (url === "https://github.com/login/oauth/access_token") return json({ access_token: TOKEN, scope: "user:email", token_type: "bearer" });
    if (url === "https://api.github.com/user") return json({ id: g.id, login: "someone", name: g.name ?? "Some One", email: null, avatar_url: "https://pictures/1" });
    if (url === "https://api.github.com/user/emails") return json([{ email: g.email, primary: true, verified: g.verified }]);
    if (url.startsWith("http") && !url.startsWith("http://127.0.0.1:") && !more.test(url)) throw new Error(`not expected: ${url}`);
    return real(input, init);
  });
}

/** A browser that keeps cookies. `send` brings a request to the server. */
export class Browser {
  cookies = new Map<string, string>();
  constructor(private readonly send: (path: string, init: RequestInit) => Promise<Response>) {}
  get cookie() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "); }
  async go(path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? "GET" : "POST") {
    const res = await this.send(path, {
      method, redirect: "manual",
      headers: { cookie: this.cookie, ...(method === "GET" ? {} : { "content-type": "application/json", origin: URL_ }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const line of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (/max-age=0/i.test(line)) this.cookies.delete(k); else this.cookies.set(k, v);
    }
    return res;
  }
  /** Click the button, and be sent back by the service. */
  async signIn(provider: "github", back: string = "code=abc") {
    const asked = await (await this.go("/api/auth/sign-in/social", { provider, callbackURL: "/app/#/attempt/abc123", errorCallbackURL: "/app/?signin=failed" })).json() as { url: string };
    const url = new URL(asked.url);
    const res = await this.go(`/api/auth/callback/${provider}?${back}&state=${url.searchParams.get("state")}`);
    return { url, location: res.headers.get("location") ?? "" };
  }
  async me() { return (await (await this.go("/api/auth/get-session")).json()) as { user: { id: string; email: string; image: string | null } } | null; }
}
