import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appAudience, appPublicKey, zendeskAccount, zendeskToken } from "@support-hub/testing";
import { startHub, type TestHub } from "@support-hub/testing/harness";
import { zendesk, zendeskAppManifest } from "@support-hub/zendesk";

let hub: TestHub;
beforeEach(async () => { hub = await startHub([zendesk({ ...zendeskAccount, appPublicKey, appAudience })]); });
afterEach(() => hub.close());
const open = (token: string) => fetch(`${hub.url}/zendesk/sidebar`, { method: "POST", body: new URLSearchParams({ token }) });

describe("sidebar", () => {
  it("opens for an agent, only inside this Zendesk", async () => {
    const response = await open(await zendeskToken(1));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors https://acme.zendesk.com");
    expect(await response.text()).toMatch(/data-session="[^"]+" data-features="zendesk"/);
  });
  it("refuses other installations, customers, suspended agents and junk", async () => {
    expect((await open(await zendeskToken(1, "https://acme.zendesk.com/api/v2/apps/installations/2.json"))).status).toBe(401);
    expect((await open(await zendeskToken(90))).status).toBe(403);
    hub.world.zendeskUsers[0].suspended = true;
    expect((await open(await zendeskToken(1))).status).toBe(403);
    expect((await open("junk")).status).toBe(401);
  });
  it("says when it isn't set up", async () => {
    const plain = await startHub([zendesk(zendeskAccount)]);
    expect((await plain.request("POST", "/zendesk/sidebar", { body: {} })).status).toBe(503);
    await plain.close();
  });
});

describe("tickets", () => {
  const tickets = () => hub.ctx.service("tickets");
  it("reads tickets and conversations", async () => {
    expect(await tickets().get("1042")).toMatchObject({ id: "1042", requester: "jordan@customer.example", assignee: "Sam Rivera", fields: { 501: null } });
    expect(await tickets().comments("1042")).toMatchObject([{ author: "Jordan Lee", fromAgent: false, public: true }]);
    await expect(tickets().get("9")).rejects.toMatchObject({ status: 404 });
  });
  it("adds private notes as the agent, and changes fields", async () => {
    await tickets().update("1042", { note: "Hello", priority: "high", fields: { 501: "bug" } }, "sam@acme.example");
    expect(hub.world.calls.at(-1)!.body).toEqual({ ticket: { priority: "high", custom_fields: [{ id: 501, value: "bug" }], comment: { body: "Hello", public: false, author_id: 1 } } });
    await expect(tickets().update("1042", { note: "Hi" }, "jordan@customer.example")).rejects.toMatchObject({ status: 403 });
  });
  it("creates and finds tickets, and reads macros", async () => {
    const ticket = await tickets().create({ subject: "New", text: "Help", requester: "new@customer.example" });
    expect(await tickets().findByRequester("new@customer.example")).toMatchObject([{ id: ticket.id }]);
    expect(await tickets().macros()).toEqual([{ id: "7", title: "Ask for a sample file" }]);
    expect(await tickets().macroText("1042", "7")).toContain("send us a file");
  });
  it("finds only active agents", async () => {
    expect(await tickets().findAgent("SAM@acme.example".toLowerCase())).toEqual({ email: "sam@acme.example", name: "Sam Rivera" });
    expect(await tickets().findAgent("jordan@customer.example")).toBeUndefined();
  });
});

it("writes the Zendesk app manifest", () => {
  const manifest = zendeskAppManifest({ hubUrl: "https://hub.example/", authorName: "A", authorEmail: "a@example.com" });
  expect(manifest).toMatchObject({ signedUrls: true, location: { support: { ticket_sidebar: { url: "https://hub.example/zendesk/sidebar" } } } });
});
