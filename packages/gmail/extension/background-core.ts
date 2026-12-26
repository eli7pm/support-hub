type Session = { get(key: string): Promise<Record<string, any>>; set(values: Record<string, unknown>): Promise<void>; remove(key: string): Promise<void> };
export type Reply = { data?: unknown; error?: string; code?: string };
type Deps = { hubUrl: string; session: Session; fetch: typeof fetch; authorize(url: string): Promise<string | undefined> };

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export function createBackground({ hubUrl, session, fetch, authorize }: Deps) {
  const send = async (path: string, init: RequestInit): Promise<Reply> => {
    const response = await fetch(hubUrl + path, init);
    const data: any = await response.json().catch(() => ({}));
    return response.ok ? { data } : { error: data.error ?? "Something went wrong. Try again.", code: data.code };
  };
  return {
    async signIn(): Promise<Reply> {
      const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      const result = await authorize(`${hubUrl}/gmail/connect?challenge=${challenge}`);
      const code = result && new URLSearchParams(new URL(result).hash.slice(1)).get("code");
      if (!code) return { error: "Sign-in was cancelled." };
      const reply = await send("/gmail/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, verifier }) });
      if (reply.error) return reply;
      await session.set({ token: (reply.data as { token: string }).token });
      return { data: {} };
    },
    async request(method: string, path: string, body?: unknown): Promise<Reply> {
      const url = new URL(path, hubUrl);
      if (url.origin !== new URL(hubUrl).origin || !url.pathname.startsWith("/api/")) return { error: "That request isn't allowed." };
      const { token } = await session.get("token");
      if (!token) return { error: "Sign in to continue.", code: "session_ended" };
      const reply = await send(url.pathname + url.search, {
        method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (reply.code === "session_ended") await session.remove("token");
      return reply;
    },
  };
}
