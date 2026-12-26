import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gmail, readChanges } from "@support-hub/gmail";
import { hub as hubPage } from "@support-hub/hub";
import { extensionId, googleApp, zendeskAccount } from "@support-hub/testing";
import { signInWithGoogle, startHub, type TestHub } from "@support-hub/testing/harness";
import { zendesk } from "@support-hub/zendesk";
import { createBackground } from "../extension/background-core.ts";

const sam = { email: "sam@acme.example", name: "Sam" };
const lena = { email: "lena@acme.example", name: "Lena" };
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
let hub: TestHub;
beforeEach(async () => {
  hub = await startHub([zendesk(zendeskAccount), hubPage({ google: googleApp, allowedDomains: ["acme.example"], adminEmails: ["sam@acme.example", "lena@acme.example"] }), gmail({ extensionId })]);
});
afterEach(() => hub.close());

describe("sign-in", () => {
  const connect = (cookie = "") => hub.request("GET", `/gmail/connect?challenge=${challenge}`, { headers: { cookie } });
  it("goes through the hub, then only to the extension, and needs its verifier", async () => {
    expect((await connect()).headers.get("location")).toMatch(/^\/auth\/google\?return=/);
    const { cookie } = await signInWithGoogle(hub, sam.email);
    const location = (await connect(cookie)).headers.get("location")!;
    expect(location.startsWith(`https://${extensionId}.chromiumapp.org/#code=`)).toBe(true);
    const code = location.split("#code=")[1];
    expect((await hub.request("POST", "/gmail/token", { body: { code, verifier: "wrong" } })).status).toBe(401);
    const { token } = (await hub.request("POST", "/gmail/token", { body: { code, verifier } })).data;
    expect((await hub.request("GET", "/api/gmail/session", { headers: { authorization: `Bearer ${token}` } })).data.agent.email).toBe(sam.email);
  });
  it("refuses people who aren't agents, even with a valid session", async () => {
    const { cookie } = await signInWithGoogle(hub, "priya@acme.example");
    expect((await connect(cookie)).status).toBe(403);
    expect((await hub.request("GET", "/api/gmail/session", { as: { email: "priya@acme.example", name: "P" } })).status).toBe(403);
  });
  it("refuses a made-up extension id", () => expect(() => gmail({ extensionId: "nope" })).toThrow());
});

describe("conversations", () => {
  const email = { thread: "t1", subject: "Help", text: "It broke", requester: "jordan@customer.example" };
  const find = (as = sam) => hub.request("GET", "/api/gmail/conversation?thread=t1&requester=jordan@customer.example", { as });
  it("creates one ticket per conversation", async () => {
    expect((await find()).data).toMatchObject({ ticket: null, matches: [{ id: "1042" }] });
    const created = await hub.request("POST", "/api/gmail/conversation/ticket", { as: sam, body: email });
    expect(created).toMatchObject({ status: 201, data: { ticket: { subject: "Help", requester: "jordan@customer.example" } } });
    expect((await hub.request("POST", "/api/gmail/conversation/ticket", { as: sam, body: email })).status).toBe(409);
    expect((await find()).data.ticket.id).toBe(created.data.ticket.id);
    expect((await find(lena)).data.ticket).toBeNull();
  });
  it("links an existing ticket, but not a missing one", async () => {
    const link = (ticketId: string) => hub.request("POST", "/api/gmail/conversation/link", { as: sam, body: { thread: "t1", ticketId } });
    expect((await link("9")).status).toBe(404);
    expect((await link("1042")).status).toBe(200);
    expect((await find()).data.ticket.id).toBe("1042");
  });
});

describe("tickets", () => {
  it("mentions agents in notes: bold, notified, and nobody else", async () => {
    const post = (text: string) => hub.request("POST", "/api/gmail/tickets/1042/notes", { as: sam, body: { text } });
    expect((await hub.request("GET", "/api/gmail/agents", { as: sam })).data).toEqual([{ id: "2", name: "Lena Ortiz" }, { id: "1", name: "Sam Rivera" }]);
    expect((await post("Ask @[Anyone](2) <b>now</b> :tada:\nThanks")).status).toBe(201);
    expect(hub.world.calls.at(-1)!.body.ticket).toMatchObject({
      comment: { html_body: "Ask <strong>@Lena Ortiz</strong> &#60;b&#62;now&#60;/b&#62; 🎉<br>Thanks", public: false }, followers: [{ user_id: "2", action: "put" }],
    });
    const before = hub.world.comments.get(1042)!.length;
    expect((await post("Ask @[Jordan](90)")).status).toBe(400);
    expect(hub.world.comments.get(1042)!).toHaveLength(before);
    expect((await hub.request("GET", "/api/gmail/emoji?q=tada", { as: sam })).data[0].emoji.text).toBe("🎉");
  });
  it("adds notes, changes fields and reads macros", async () => {
    await hub.request("POST", "/api/gmail/tickets/1042/notes", { as: sam, body: { text: "Called them" } });
    expect((await hub.request("GET", "/api/gmail/tickets/1042", { as: sam })).data.notes).toMatchObject([{ author: "Sam Rivera", text: "Called them" }]);
    expect((await hub.request("PATCH", "/api/gmail/tickets/1042", { as: sam, body: { status: "pending", tags: ["a"] } })).data.ticket).toMatchObject({ status: "pending", tags: ["a"] });
    expect((await hub.request("GET", "/api/gmail/tickets/1042/macros/7", { as: sam })).data.text).toContain("send us a file");
  });
  it("accepts only known changes", () => {
    expect(readChanges({ priority: "high", assignee: 5 })).toEqual({ priority: "high" });
    for (const bad of [{}, { status: "deleted" }, { tags: ["two words"] }, { priority: 1 }]) expect(() => readChanges(bad)).toThrow();
  });
});

describe("extension background", () => {
  const setup = () => {
    const store: Record<string, any> = {};
    const session = { get: async (key: string) => ({ [key]: store[key] }), set: async (v: object) => { Object.assign(store, v); }, remove: async (key: string) => { delete store[key]; } };
    const fetcher = vi.fn(async (_url: any, _init?: any) => Response.json({ token: "tok" }));
    return { store, fetcher, background: createBackground({ hubUrl: "https://hub.example", session, fetch: fetcher as any, authorize: async () => `https://${extensionId}.chromiumapp.org/#code=abc` }) };
  };
  it("signs in and sends the token only to the hub's API", async () => {
    const { background, fetcher } = setup();
    expect(await background.request("GET", "/api/x")).toMatchObject({ code: "session_ended" });
    await background.signIn();
    await background.request("GET", "/api/x?a=1");
    expect(fetcher).toHaveBeenLastCalledWith("https://hub.example/api/x?a=1", expect.objectContaining({ headers: { authorization: "Bearer tok" } }));
    const count = fetcher.mock.calls.length;
    for (const path of ["https://evil.example/api/x", "//evil.example/api/x", "/app/people", "/api/../app/people"]) expect((await background.request("GET", path)).error).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(count);
  });
  it("forgets an ended session", async () => {
    const { background, fetcher, store } = setup();
    await background.signIn();
    fetcher.mockResolvedValueOnce(Response.json({ error: "Ended", code: "session_ended" }, { status: 401 }));
    await background.request("GET", "/api/x");
    expect(store.token).toBeUndefined();
  });
});
