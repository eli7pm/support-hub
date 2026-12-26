import type { AddressInfo } from "node:net";
import { type Agent, createHub, type HubContext, type Plugin } from "@support-hub/core";
import { FakeWorld, hubSecret } from "./index.ts";

export async function startHub(plugins: Plugin[], world = new FakeWorld()) {
  const logs: Record<string, unknown>[] = [];
  const contexts: Record<string, HubContext> = {};
  // The hub keeps plugin contexts private, so tests collect them as each plugin is set up.
  const watched = plugins.map((plugin) => ({ ...plugin, setup: (ctx: HubContext) => { contexts[plugin.name] = ctx; plugin.setup(ctx); } }));
  const hub = createHub({ baseUrl: "http://hub.test", secret: hubSecret, plugins: watched, fetch: world.fetch, log: (line) => logs.push(line) });
  const server = await hub.listen(0, "127.0.0.1");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const shared = () => Object.values(contexts)[0]!;
  const request = async (method: string, path: string, options: { as?: Agent; body?: unknown; headers?: Record<string, string> } = {}) => {
    const response = await fetch(url + path, {
      method, redirect: "manual", body: options.body === undefined ? undefined : JSON.stringify(options.body),
      headers: { ...(options.body !== undefined && { "content-type": "application/json" }), ...(options.as && { authorization: `Bearer ${shared().agentToken(options.as)}` }), ...options.headers },
    });
    const text = await response.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch {}
    return { status: response.status, data, headers: response.headers };
  };
  return { ...hub, contexts, get ctx() { return shared(); }, world, logs, url, request };
}
export type TestHub = Awaited<ReturnType<typeof startHub>>;

const cookiesFrom = (headers: Headers) => headers.getSetCookie().map((c) => c.split(";")[0]!).join("; ");

export async function connectSlack(hub: TestHub, email: string, slackEmail = email) {
  const start = new URL(hub.ctx.service("chat").connectUrl(email));
  const consent = await hub.request("GET", start.pathname + start.search);
  const state = new URL(consent.headers.get("location")!).searchParams.get("state")!;
  return hub.request("GET", `/auth/slack/callback?${new URLSearchParams({ code: slackEmail, state })}`, { headers: { cookie: cookiesFrom(consent.headers) } });
}

export async function signInWithGoogle(hub: TestHub, email: string, returnTo = "/") {
  const start = await hub.request("GET", `/auth/google?return=${encodeURIComponent(returnTo)}`);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const done = await hub.request("GET", `/auth/google/callback?${new URLSearchParams({ code: email, state })}`, { headers: { cookie: cookiesFrom(start.headers) } });
  return { ...done, cookie: cookiesFrom(done.headers) };
}
