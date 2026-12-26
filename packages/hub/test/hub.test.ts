import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHub } from "@support-hub/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hub as hubPage, safeReturn } from "@support-hub/hub";
import { slack } from "@support-hub/slack";
import { googleApp, hubSecret, slackApp } from "@support-hub/testing";
import { connectSlack, signInWithGoogle, startHub, type TestHub } from "@support-hub/testing/harness";

const options = { google: googleApp, allowedDomains: ["acme.example"], adminEmails: ["sam@acme.example", "lena@acme.example"] };
let hub: TestHub;
let sam: string;
const as = (cookie: string) => ({ headers: { cookie, "x-support-hub": "1" } });
beforeEach(async () => { hub = await startHub([hubPage(options), slack(slackApp)]); sam = (await signInWithGoogle(hub, "sam@acme.example")).cookie; });
afterEach(() => hub.close());

describe("sign-in", () => {
  it("signs in work accounts and says who they are", async () => {
    expect((await hub.request("GET", "/app/me", as(sam))).data).toMatchObject({ name: "Sam Rivera", admin: true, features: ["hub", "slack"], slack: { connected: false } });
    expect((await hub.request("GET", "/app/me")).data.code).toBe("signed_out");
  });
  it("refuses other domains, unverified emails and a copied callback", async () => {
    expect((await signInWithGoogle(hub, "jordan@customer.example")).status).toBe(403);
    expect((await signInWithGoogle(hub, "unverified@acme.example")).status).toBe(403);
    const state = hub.contexts.hub!.vault.sign("google-state", { nonce: "n", returnTo: "/" }, 60);
    expect((await hub.request("GET", `/auth/google/callback?code=sam@acme.example&state=${state}`)).status).toBe(400);
  });
  it("only returns to its own pages", () => {
    expect(safeReturn("/gmail/connect?challenge=x")).toBe("/gmail/connect?challenge=x");
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", undefined, "/a\nb"]) expect(safeReturn(bad)).toBe("/");
  });
  it("refuses changes without the page's own header", async () => expect((await hub.request("POST", "/app/sign-out", { headers: { cookie: sam } })).status).toBe(403));
});

describe("admins", () => {
  it("keeps admin pages from everyone else", async () => {
    const priya = (await signInWithGoogle(hub, "priya@acme.example")).cookie;
    for (const path of ["/app/people", "/app/channels", "/app/errors"]) expect((await hub.request("GET", path, as(priya))).status).toBe(403);
    expect((await hub.request("PUT", "/app/admins/priya@acme.example", as(priya))).status).toBe(403);
  });
  it("always keeps two, and only adds people it knows", async () => {
    expect((await hub.request("DELETE", "/app/admins/lena@acme.example", as(sam))).status).toBe(409);
    expect((await hub.request("PUT", "/app/admins/priya@acme.example", as(sam))).status).toBe(400);
    await signInWithGoogle(hub, "priya@acme.example");
    expect((await hub.request("PUT", "/app/admins/priya@acme.example", as(sam))).status).toBe(200);
    expect((await hub.request("DELETE", "/app/admins/lena@acme.example", as(sam))).status).toBe(200);
  });
  it("needs two admins and a domain to start", () => {
    expect(() => hubPage({ ...options, adminEmails: ["sam@acme.example", "SAM@acme.example"] })).toThrow("at least 2");
    expect(() => hubPage({ ...options, allowedDomains: [] })).toThrow("domain");
  });
});

describe("invites", () => {
  const invite = (body: object) => hub.request("POST", "/app/invites", { ...as(sam), body });
  it("sends a Slack message, or gives a link when Slack can't", async () => {
    expect((await invite({ email: "priya@acme.example" })).data).toMatchObject({ delivered: false, link: "http://hub.test" });
    await connectSlack(hub, "sam@acme.example");
    expect((await invite({ email: "priya@acme.example" })).data.delivered).toBe(true);
    expect(hub.world.directMessages).toMatchObject([{ to: "U2" }]);
    expect((await invite({ email: "nobody@acme.example" })).data).toMatchObject({ delivered: false, problem: expect.stringContaining("isn't in this Slack") });
    expect((await invite({ email: "x@other.example" })).status).toBe(400);
  });
  it("takes the admin role back when the invite is revoked", async () => {
    await invite({ email: "priya@acme.example", admin: true });
    const priya = async () => (await hub.request("GET", "/app/people", as(sam))).data.find((p: any) => p.email === "priya@acme.example");
    expect(await priya()).toMatchObject({ admin: true, status: "Invited" });
    await hub.request("DELETE", "/app/invites/priya@acme.example", as(sam));
    expect(await priya()).toBeUndefined();
  });
});

describe("mentions", () => {
  it("starts with people only, and lets admins allow each team on its own", async () => {
    await connectSlack(hub, "sam@acme.example");
    const priya = (await signInWithGoogle(hub, "priya@acme.example")).cookie;
    const agent = { as: { email: "sam@acme.example", name: "Sam" } };
    const groups = async () => (await hub.request("GET", "/api/slack/options", agent)).data.mentions.filter((m: any) => m.kind === "group").map((m: any) => m.name);
    await hub.request("PUT", "/app/channels/C1", as(sam));
    const post = async (text: string) => (await hub.request("POST", "/api/slack/tickets/1042/threads", { ...agent, body: { channelId: "C1", text } })).status;
    expect(await groups()).toEqual([]);
    expect([await post("@[Priya](U2) hi"), await post("@[on-call](S1) hi"), await post("@[here](here) hi")]).toEqual([201, 403, 403]);
    expect((await hub.request("PUT", "/app/mentions/S1", as(sam))).status).toBe(200);
    expect(await groups()).toEqual(["on-call"]);
    expect([await post("@[on-call](S1) hi"), await post("@[billing-team](S2) hi")]).toEqual([201, 403]);
    await hub.request("DELETE", "/app/mentions/people", as(sam));
    expect(await post("@[Priya](U2) hi")).toBe(403);
    expect((await hub.request("PUT", "/app/mentions/S9", as(sam))).status).toBe(404);
    for (const method of ["PUT", "DELETE"]) expect((await hub.request(method, "/app/mentions/S1", as(priya))).status).toBe(403);
  });
  it("refuses a setting that isn't a mention", () => expect(() => hubPage({ ...options, allowedMentions: [{ id: "on-call", name: "on-call" }] })).toThrow("isn't something agents can mention"));
});

describe("channels", () => {
  it("allows none until an admin adds one", async () => {
    await connectSlack(hub, "sam@acme.example");
    const agent = { as: { email: "sam@acme.example", name: "Sam" } };
    const channels = async () => (await hub.request("GET", "/api/slack/options", agent)).data.channels;
    expect(await channels()).toEqual([]);
    expect((await hub.request("PUT", "/app/channels/C1", as(sam))).status).toBe(200);
    expect(await channels()).toEqual([{ id: "C1", name: "engineering-help" }]);
    expect((await hub.request("PUT", "/app/channels/C9", as(sam))).status).toBe(404);
    await hub.request("DELETE", "/app/channels/C1", as(sam));
    expect(await channels()).toEqual([]);
  });
  it("starts with the channels from the settings, but never brings back one an admin removed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "support-hub-"));
    const start = async () => {
      const running = createHub({ baseUrl: "http://hub.test", secret: hubSecret, database: join(dir, "hub.db"), fetch: hub.world.fetch, log: () => {}, plugins: [hubPage({ ...options, allowedChannels: [{ id: "C1", name: "engineering-help" }] })] });
      const { port } = (await running.listen(0, "127.0.0.1")).address() as AddressInfo;
      const call = async (method: string) => (await fetch(`http://127.0.0.1:${port}/app/channels${method === "GET" ? "" : "/C1"}`, { method, ...as(sam) })).json();
      return { running, call };
    };
    const first = await start();
    expect((await first.call("GET")).allowed).toEqual([{ id: "C1", name: "engineering-help" }]);
    await first.call("DELETE");
    await first.running.close();
    const second = await start();
    expect((await second.call("GET")).allowed).toEqual([]);
    await second.running.close();
    rmSync(dir, { recursive: true });
  });
  it("refuses something that isn't a channel id", () => expect(() => hubPage({ ...options, allowedChannels: [{ id: "#general", name: "general" }] })).toThrow("isn't a Slack channel id"));
});
