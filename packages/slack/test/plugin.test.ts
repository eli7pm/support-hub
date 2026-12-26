import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { slack } from "@support-hub/slack";
import { isThreadNote } from "@support-hub/slack/notes";
import { FakeWorld, signSlackEvent, slackApp, zendeskAccount } from "@support-hub/testing";
import { connectSlack, startHub, type TestHub } from "@support-hub/testing/harness";
import { zendesk } from "@support-hub/zendesk";

const sam = { email: "sam@acme.example", name: "Sam Rivera" };
const lena = { email: "lena@acme.example", name: "Lena Ortiz" };
const threads = "/api/slack/tickets/1042/threads";
let hub: TestHub;
beforeEach(async () => { hub = await startHub([zendesk(zendeskAccount), slack(slackApp)]); });
afterEach(() => hub.close());
const start = (text = "Seen this before?") => hub.request("POST", threads, { as: sam, body: { channelId: "C1", text } });
const notes = () => hub.world.comments.get(1042)!.filter((c) => !c.public);

describe("connecting", () => {
  it("stores the person's own token, encrypted", async () => {
    expect((await hub.request("GET", "/api/slack/status", { as: sam })).data).toMatchObject({ connected: false });
    expect((await connectSlack(hub, sam.email)).status).toBe(200);
    expect((await hub.request("GET", "/api/slack/status", { as: sam })).data).toEqual({ connected: true });
    expect(JSON.stringify(hub.contexts.slack!.db.prepare("SELECT * FROM slack_tokens").all())).not.toContain("xoxp");
  });
  it("refuses someone else's Slack account, a missing cookie and a forged link", async () => {
    expect((await connectSlack(hub, sam.email, "priya@acme.example")).status).toBe(403);
    const state = hub.contexts.slack!.vault.sign("slack-state", { email: sam.email, nonce: "n" }, 60);
    expect((await hub.request("GET", `/auth/slack/callback?code=${sam.email}&state=${state}`)).status).toBe(400);
    expect((await hub.request("GET", "/auth/slack?t=forged.token")).status).toBe(400);
  });
  it("asks to connect again when Slack ends the access", async () => {
    await connectSlack(hub, sam.email);
    hub.world.slackUsers = hub.world.slackUsers.filter((u) => u.id !== "U1");
    expect(await hub.request("GET", "/api/slack/options", { as: sam })).toMatchObject({ status: 409, data: { code: "slack_reconnect" } });
  });
});

describe("threads", () => {
  beforeEach(() => connectSlack(hub, sam.email));

  it("starts a thread as the agent, with a ticket link and one note", async () => {
    expect((await start("Ask @[Priya](U2) <b>")).data).toMatchObject({ noted: true });
    const [message] = [...hub.world.messages.values()][0]!;
    expect(message).toMatchObject({ user: "U1", text: expect.stringContaining("Ask <@U2> &lt;b&gt;") });
    expect(message!.text).toContain("<https://acme.zendesk.com/agent/tickets/1042|Ticket #1042>");
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ author_id: 1, plain_body: expect.stringContaining("Ask @Priya <b>") });
    expect(isThreadNote(notes()[0].plain_body)).toBe(true);
  });
  it("keeps replies in Slack: no notes, nothing stored", async () => {
    const { id } = (await start()).data;
    await hub.request("POST", `${threads}/${id}/replies`, { as: sam, body: { text: "More detail", broadcast: true } });
    expect(notes()).toHaveLength(1);
    expect(hub.world.calls.at(-1)!.body).toMatchObject({ text: "More detail", reply_broadcast: "true" });
    expect(JSON.stringify(hub.contexts.slack!.db.prepare("SELECT * FROM slack_threads").all())).not.toContain("More detail");
  });
  it("counts unread replies until they're read, and shows reactions", async () => {
    const { id } = (await start()).data;
    const key = [...hub.world.messages.keys()][0]!;
    const reply = hub.world.addReply("C1", key.slice(3), "U2", "Yes :+1:");
    Object.assign(reply, { reactions: [{ name: "tada", count: 1, users: ["U1"] }] });
    let [thread] = (await hub.request("GET", threads, { as: sam })).data;
    expect(thread.unread).toBe(1);
    expect(thread.messages[1]).toMatchObject({ author: "Priya", unread: true, reactions: [{ emoji: { text: "🎉" }, people: ["Sam"] }] });
    await hub.request("POST", `${threads}/${id}/read`, { as: sam, body: { ts: reply.ts } });
    [thread] = (await hub.request("GET", threads, { as: sam })).data;
    expect(thread.unread).toBe(0);
  });
  it("links an existing thread once, and unlinks it", async () => {
    const ts = "1700000000.000100";
    hub.world.messages.set(`C2:${ts}`, [{ ts, user: "U2", text: "Older thread" }]);
    const link = () => hub.request("POST", "/api/slack/tickets/1042/links", { as: sam, body: { url: "https://acme.slack.com/archives/C2/p1700000000000100" } });
    const { id } = (await link()).data;
    expect((await link()).status).toBe(409);
    expect((await hub.request("DELETE", `/api/slack/tickets/7/threads/${id}`, { as: sam })).status).toBe(404);
    expect((await hub.request("DELETE", `${threads}/${id}`, { as: sam })).data).toEqual({ noted: true });
    expect(notes().map((n) => n.plain_body.split("\n")[0])).toEqual(["Slack thread linked from #billing:", "Slack thread unlinked from #billing:"]);
    expect(notes().every((n) => isThreadNote(n.plain_body))).toBe(true);
    expect(isThreadNote("Slack thread looks stuck")).toBe(false);
  });
  it("still saves the thread when the note fails, and says so", async () => {
    const update = hub.ctx.service("tickets").update;
    hub.ctx.service("tickets").update = async () => { throw new Error("down"); };
    expect((await start()).data.noted).toBe(false);
    hub.ctx.service("tickets").update = update;
    expect((await hub.request("GET", threads, { as: sam })).data).toHaveLength(1);
  });
  it("needs each person's own connection, and an active agent", async () => {
    expect((await hub.request("GET", threads, { as: lena })).data.code).toBe("slack_reconnect");
    expect((await hub.request("GET", threads, { as: { email: "jordan@customer.example", name: "J" } })).status).toBe(403);
  });
  it("refuses empty messages and unknown channels", async () => {
    expect((await start(" ")).status).toBe(400);
    expect((await hub.request("POST", threads, { as: sam, body: { channelId: "C9", text: "Hi" } })).status).toBe(403);
  });
});

describe("live updates", () => {
  it("tells open sidebars when Slack reports a change, and ignores bad or foreign events", async () => {
    await connectSlack(hub, sam.email);
    await start();
    const threadTs = [...hub.world.messages.keys()][0]!.slice(3);
    const stop = new AbortController();
    const live = await fetch(`${hub.url}/api/slack/tickets/1042/live`, { headers: { authorization: `Bearer ${hub.ctx.agentToken(sam)}` }, signal: stop.signal });
    const reader = live.body!.pipeThrough(new TextDecoderStream()).getReader();
    expect((await reader.read()).value).toContain("ready");
    const send = (options = {}) => fetch(`${hub.url}/slack/events`, { method: "POST", ...signSlackEvent({ type: "message", channel: "C1", ts: "9.0", thread_ts: threadTs }, options) });
    expect((await send({ secret: "wrong" })).status).toBe(401);
    const next = reader.read();
    expect((await send({ teamId: "T2" })).status).toBe(200);
    expect(await Promise.race([next, new Promise((resolve) => setTimeout(resolve, 80, "quiet"))])).toBe("quiet");
    expect((await send()).status).toBe(200);
    expect((await next).value).toContain("event: changed");
    stop.abort();
  });
});

it("works without Zendesk, and with a fixed channel list", async () => {
  const alone = await startHub([slack({ ...slackApp, allowedChannels: ["C2"] })], new FakeWorld());
  await connectSlack(alone, sam.email);
  expect((await alone.request("GET", "/api/slack/options", { as: sam })).data.channels).toEqual([{ id: "C2", name: "billing" }]);
  expect((await alone.request("POST", threads, { as: sam, body: { channelId: "C1", text: "Hi" } })).status).toBe(403);
  expect((await alone.request("POST", threads, { as: sam, body: { channelId: "C2", text: "Hi" } })).data.noted).toBe(true);
  await alone.close();
});

it("only allows the chosen mentions, in the list and when sending", async () => {
  const strict = await startHub([slack({ ...slackApp, allowedMentions: ["people", "S1"] })], new FakeWorld());
  await connectSlack(strict, sam.email);
  const { mentions } = (await strict.request("GET", "/api/slack/options", { as: sam })).data;
  expect(mentions.filter((m: any) => m.kind === "group").map((m: any) => m.id)).toEqual(["S1"]);
  const post = (text: string) => strict.request("POST", threads, { as: sam, body: { channelId: "C1", text } });
  const { id } = (await post("@[Priya](U2) @[on-call](S1)")).data;
  expect(id).toBeTruthy();
  const sent = () => strict.world.calls.filter((c) => c.url.endsWith("chat.postMessage")).length;
  const before = sent();
  expect(await post("@[on-call](S2)")).toMatchObject({ status: 403 });
  expect(await strict.request("POST", `${threads}/${id}/replies`, { as: sam, body: { text: "@[channel](channel)" } })).toMatchObject({ status: 403, data: { error: expect.stringContaining("@channel") } });
  expect(sent()).toBe(before);
  expect((await strict.request("GET", "/api/slack/emoji?q=tada", { as: sam })).data[0]).toMatchObject({ name: "tada", emoji: { text: "🎉" } });
  await strict.close();
});
