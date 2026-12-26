import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Response } from "express";
import { type Agent, type HubContext, HttpError, type Plugin, requireText, requireTicketId } from "@support-hub/core";
import { SlackClient, slackCall, toPerson } from "./client.ts";
import { threadNote } from "./notes.ts";
import { type Directory, emojiPart, findEmoji, mentionsIn, parsePermalink, parseSlackText, plainText, toSlackText } from "./text.ts";

export type { Part } from "./text.ts";
export type SlackOptions = {
  clientId: string;
  clientSecret: string;
  signingSecret: string;
  teamId: string;
  /** Used when the hub page isn't installed. Leave out to allow every channel the agent has joined. */
  allowedChannels?: string[];
  /** Also for use without the hub page: "people", "here", "channel" or team ids. Leave out to allow all. */
  allowedMentions?: string[];
  authorizeUrl?: string;
};

type Thread = { id: number; ticketId: string; channelId: string; channelName: string; ts: string; url: string };

export const userScopes = ["channels:read", "groups:read", "channels:history", "groups:history", "chat:write", "im:write", "users:read", "users:read.email", "usergroups:read", "reactions:read", "emoji:read"];
const threadColumns = "id, ticket_id AS ticketId, channel_id AS channelId, channel_name AS channelName, ts, url";
const DIRECTORY_MS = 10 * 60_000;

export function slack(options: SlackOptions): Plugin {
  return { name: "slack", provides: ["chat"], setup: (ctx) => setup(ctx, options) };
}

function setup(ctx: HubContext, options: SlackOptions): void {
  const { app, db, vault, log } = ctx;
  const redirectUri = `${ctx.baseUrl}/auth/slack/callback`;
  const listeners = new Map<string, Set<Response>>();
  const directories = new Map<string, { at: number; value: Promise<Directory & { list: { id: string; name: string; kind: "person" | "group" }[]; avatars: Map<string, string> }> }>();
  db.exec(`
    CREATE TABLE IF NOT EXISTS slack_tokens (email TEXT PRIMARY KEY, slack_id TEXT NOT NULL, token TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS slack_threads (id INTEGER PRIMARY KEY, ticket_id TEXT NOT NULL, channel_id TEXT NOT NULL, channel_name TEXT NOT NULL,
      ts TEXT NOT NULL, url TEXT NOT NULL, UNIQUE (ticket_id, channel_id, ts));
    CREATE TABLE IF NOT EXISTS slack_reads (email TEXT NOT NULL, thread_id INTEGER NOT NULL REFERENCES slack_threads (id) ON DELETE CASCADE, ts TEXT NOT NULL, PRIMARY KEY (email, thread_id));`);

  const connection = (email: string) => db.prepare("SELECT slack_id AS slackId, token FROM slack_tokens WHERE email = ?").get(email) as { slackId: string; token: string } | undefined;
  const clientFor = (email: string) => {
    const row = connection(email);
    if (!row) throw new HttpError(409, "Connect Slack first.", "slack_reconnect");
    return new SlackClient(vault.decrypt(row.token), ctx.fetch);
  };
  const connectUrl = (email: string) => `${ctx.baseUrl}/auth/slack?t=${encodeURIComponent(vault.sign("slack-connect", { email }, 900))}`;
  const allowed = (id: string) => ctx.optional("channelPolicy")?.allows(id) ?? options.allowedChannels?.includes(id) ?? true;
  const canMention = (id: string) => {
    const key = /^[UW]/.test(id) ? "people" : id;
    return ctx.optional("mentionPolicy")?.allows(key) ?? options.allowedMentions?.includes(key) ?? true;
  };
  const messageFrom = (body: any): string => {
    const text = requireText(body?.text, "A message", 3000);
    const blocked = mentionsIn(text).find((m) => !canMention(m.id));
    if (blocked) throw new HttpError(403, `You can't mention @${blocked.name} from here. Ask an admin to allow it.`);
    return text;
  };
  const disconnect = (email: string) => { db.prepare("DELETE FROM slack_tokens WHERE email = ?").run(email); directories.delete(email); };

  const directoryFor = (email: string) => {
    const cached = directories.get(email);
    if (cached && Date.now() - cached.at < DIRECTORY_MS) return cached.value;
    const client = clientFor(email);
    const value = Promise.all([client.people(), client.groups(), client.emoji()]).then(([people, groups, emoji]) => ({
      people: new Map(people.map((p) => [p.id, p.name])), groups: new Map(groups.map((g) => [g.id, g.handle])), emoji,
      avatars: new Map(people.flatMap((p) => (p.avatar ? [[p.id, p.avatar] as const] : []))),
      list: [...people.map((p) => ({ id: p.id, name: p.name, kind: "person" as const })), ...groups.map((g) => ({ id: g.id, name: g.handle, kind: "group" as const }))],
    }));
    directories.set(email, { at: Date.now(), value });
    value.catch(() => directories.delete(email));
    return value;
  };

  ctx.provide("chat", {
    isConnected: (email) => connection(email) !== undefined,
    connectUrl, disconnect,
    channels: (email) => clientFor(email).channels(),
    teams: async (email) => (await clientFor(email).groups()).map((g) => ({ id: g.id, name: g.handle })),
    directMessage: async (from, to, text) => {
      const client = clientFor(from);
      const person = (await client.people()).find((p) => p.email === to.toLowerCase());
      if (!person) throw new HttpError(404, `${to} isn't in this Slack workspace.`);
      const { channel } = await client.call("conversations.open", { users: person.id });
      await client.post(channel.id, toSlackText(text));
    },
  });

  app.get("/auth/slack", (req, res) => {
    const request = vault.verify<{ email: string }>("slack-connect", String(req.query.t ?? ""));
    if (!request) throw new HttpError(400, "This link has expired. Go back and click Connect Slack again.");
    const url = new URL(options.authorizeUrl ?? "https://slack.com/oauth/v2/authorize");
    const nonce = randomBytes(16).toString("base64url");
    res.cookie("slack_oauth", nonce, { httpOnly: true, sameSite: "lax", secure: ctx.baseUrl.startsWith("https:"), maxAge: 900_000, path: "/auth/slack" });
    url.search = new URLSearchParams({ client_id: options.clientId, user_scope: userScopes.join(","), team: options.teamId, redirect_uri: redirectUri, state: vault.sign("slack-state", { email: request.email, nonce }, 900) }).toString();
    res.redirect(url.toString());
  });

  app.get("/auth/slack/callback", async (req, res) => {
    const state = vault.verify<{ email: string; nonce: string }>("slack-state", String(req.query.state ?? ""));
    if (!state || !(req.get("cookie") ?? "").split("; ").includes(`slack_oauth=${state.nonce}`)) throw new HttpError(400, "This sign-in has expired. Start again from Support Hub.");
    if (typeof req.query.code !== "string") throw new HttpError(400, "Slack wasn't connected.");
    const grant = await slackCall(ctx.fetch, "oauth.v2.access", { client_id: options.clientId, client_secret: options.clientSecret, code: req.query.code, redirect_uri: redirectUri });
    const token: string = grant.authed_user.access_token;
    const person = toPerson((await new SlackClient(token, ctx.fetch).call("users.info", { user: grant.authed_user.id })).user);
    // Without this check, someone could send their own connect link to a coworker and receive that coworker's access.
    if (grant.team?.id !== options.teamId || person.email !== state.email) {
      log.warn("slack.connect_refused", { email: state.email });
      throw new HttpError(403, "Use the Slack account with your work email, in your company's workspace.");
    }
    db.prepare("INSERT INTO slack_tokens (email, slack_id, token) VALUES (?, ?, ?) ON CONFLICT (email) DO UPDATE SET slack_id = excluded.slack_id, token = excluded.token").run(state.email, person.id, vault.encrypt(token));
    directories.delete(state.email);
    log.info("slack.connected", { email: state.email });
    res.type("html").send("<!doctype html><title>Slack connected</title><h1>Slack is connected</h1><p>You can close this tab.</p>");
  });

  app.post("/slack/events", (req, res) => {
    if (!validSignature(options.signingSecret, req.get("x-slack-request-timestamp"), req.rawBody ?? "", req.get("x-slack-signature"))) throw new HttpError(401, "Bad signature.");
    if (req.body.type === "url_verification") { res.json({ challenge: req.body.challenge }); return; }
    if (req.body.team_id === options.teamId && req.body.event) {
      const { channel, item, message, ts, thread_ts: parent } = req.body.event;
      const channelId = typeof channel === "string" ? channel : item?.channel;
      const threadTs = parent ?? message?.thread_ts ?? item?.ts ?? ts;
      const rows = item
        ? db.prepare("SELECT ticket_id AS ticketId FROM slack_threads WHERE channel_id = ?").all(channelId ?? "")
        : db.prepare("SELECT ticket_id AS ticketId FROM slack_threads WHERE channel_id = ? AND ts = ?").all(channelId ?? "", threadTs ?? "");
      for (const row of rows as { ticketId: string }[]) notify(row.ticketId);
    }
    res.json({ ok: true });
  });

  const notify = (ticketId: string) => listeners.get(ticketId)?.forEach((res) => res.write("event: changed\ndata: {}\n\n"));
  const threadOn = (id: unknown, ticketId: string): Thread => {
    const thread = db.prepare(`SELECT ${threadColumns} FROM slack_threads WHERE id = ? AND ticket_id = ?`).get(Number(id) || 0, ticketId) as Thread | undefined;
    if (!thread) throw new HttpError(404, "That thread isn't on this ticket.");
    return thread;
  };
  const markRead = (email: string, threadId: number, ts: string) =>
    db.prepare("INSERT INTO slack_reads (email, thread_id, ts) VALUES (?, ?, ?) ON CONFLICT (email, thread_id) DO UPDATE SET ts = MAX(ts, excluded.ts)").run(email, threadId, ts);
  const note = async (ticketId: string, agent: Agent, text: string): Promise<boolean> => {
    const tickets = ctx.optional("tickets");
    if (!tickets) return true;
    try {
      await tickets.update(ticketId, { note: text }, agent.email);
      return true;
    } catch (error) {
      log.error("slack.note_failed", { ticketId, error });
      return false;
    }
  };
  const saveThread = async (agent: Agent, client: SlackClient, ticketId: string, channel: { id: string; name: string }, ts: string): Promise<Thread> => {
    const url = await client.permalink(channel.id, ts);
    const { changes, lastInsertRowid } = db.prepare("INSERT OR IGNORE INTO slack_threads (ticket_id, channel_id, channel_name, ts, url) VALUES (?, ?, ?, ?, ?)").run(ticketId, channel.id, channel.name, ts, url);
    if (!changes) throw new HttpError(409, "That thread is already on this ticket.");
    markRead(agent.email, Number(lastInsertRowid), ts);
    return threadOn(lastInsertRowid, ticketId);
  };
  const joinedChannel = async (client: SlackClient, id: string) => {
    const channel = (await client.channels()).find((c) => c.id === id);
    if (!channel || !allowed(id)) throw new HttpError(403, "That channel isn't available here.");
    return channel;
  };

  const api = "/api/slack";
  app.use(api, ctx.requireAgent);
  app.get(`${api}/status`, (req, res) => {
    const { email } = req.agent!;
    res.json(connection(email) ? { connected: true } : { connected: false, connectUrl: connectUrl(email) });
  });
  app.get(`${api}/options`, async (req, res) => {
    const { email } = req.agent!;
    const [channels, directory] = await Promise.all([clientFor(email).channels(), directoryFor(email)]);
    res.json({ channels: channels.filter((c) => allowed(c.id)), mentions: [{ id: "here", name: "here", kind: "group" }, { id: "channel", name: "channel", kind: "group" }, ...directory.list].filter((m) => canMention(m.id)) });
  });
  app.get(`${api}/emoji`, async (req, res) => {
    const { emoji } = await directoryFor(req.agent!.email);
    res.json(findEmoji(typeof req.query.q === "string" ? req.query.q.slice(0, 50) : "", emoji));
  });

  app.get(`${api}/tickets/:ticket/threads`, async (req, res) => {
    const { email } = req.agent!;
    const client = clientFor(email);
    const directory = await directoryFor(email);
    const me = connection(email)!.slackId;
    const threads = db.prepare(`SELECT ${threadColumns} FROM slack_threads WHERE ticket_id = ? ORDER BY id DESC`).all(requireTicketId(req.params.ticket)) as Thread[];
    res.json(await Promise.all(threads.map(async (thread) => {
      const base = { id: thread.id, channelName: thread.channelName, url: thread.url };
      if (!allowed(thread.channelId)) return { ...base, messages: [], unread: 0, problem: "This channel isn't available here anymore." };
      try {
        const readTs = (db.prepare("SELECT ts FROM slack_reads WHERE email = ? AND thread_id = ?").get(email, thread.id) as { ts: string } | undefined)?.ts ?? "0";
        const messages = (await client.replies(thread.channelId, thread.ts)).map((m) => ({
          ts: m.ts, author: directory.people.get(m.user ?? "") ?? m.username ?? "Someone", avatar: directory.avatars.get(m.user ?? ""), mine: m.user === me,
          unread: m.user !== me && Number(m.ts) > Number(readTs), parts: parseSlackText(m.text, directory),
          reactions: (m.reactions ?? []).map((r) => ({ emoji: emojiPart(r.name, directory.emoji), count: r.count, people: r.users.map((u) => directory.people.get(u) ?? "Someone") })),
        }));
        return { ...base, messages, unread: messages.filter((m) => m.unread).length };
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return { ...base, messages: [], unread: 0, problem: error.message };
        throw error;
      }
    })));
  });

  app.post(`${api}/tickets/:ticket/threads`, async (req, res) => {
    const agent = req.agent!;
    const ticketId = requireTicketId(req.params.ticket);
    const text = messageFrom(req.body);
    const client = clientFor(agent.email);
    const channel = await joinedChannel(client, String(req.body.channelId));
    const ticketUrl = ctx.optional("tickets") ? (await ctx.service("tickets").get(ticketId)).url : undefined;
    const ts = await client.post(channel.id, `${toSlackText(text)}\n\n:ticket: ${ticketUrl ? `<${ticketUrl}|Ticket #${ticketId}>` : `Ticket #${ticketId}`}`);
    const thread = await saveThread(agent, client, ticketId, channel, ts);
    const noted = await note(ticketId, agent, `${threadNote("started in", channel.name)}\n\n${plainText(text)}\n\n${thread.url}`);
    notify(ticketId);
    res.status(201).json({ id: thread.id, noted });
  });

  app.post(`${api}/tickets/:ticket/links`, async (req, res) => {
    const agent = req.agent!;
    const ticketId = requireTicketId(req.params.ticket);
    const target = parsePermalink(requireText(req.body?.url, "A Slack link", 500));
    if (!target) throw new HttpError(400, "Paste a link to a Slack message (Copy link in Slack).");
    const client = clientFor(agent.email);
    const channel = await joinedChannel(client, target.channelId);
    await client.replies(channel.id, target.ts);
    const thread = await saveThread(agent, client, ticketId, channel, target.ts);
    const noted = await note(ticketId, agent, `${threadNote("linked from", channel.name)}\n${thread.url}`);
    notify(ticketId);
    res.status(201).json({ id: thread.id, noted });
  });

  app.delete(`${api}/tickets/:ticket/threads/:thread`, async (req, res) => {
    const ticketId = requireTicketId(req.params.ticket);
    const thread = threadOn(req.params.thread, ticketId);
    db.prepare("DELETE FROM slack_threads WHERE id = ?").run(thread.id);
    const noted = await note(ticketId, req.agent!, `${threadNote("unlinked from", thread.channelName)}\n${thread.url}`);
    notify(ticketId);
    res.json({ noted });
  });

  app.post(`${api}/tickets/:ticket/threads/:thread/replies`, async (req, res) => {
    const { email } = req.agent!;
    const ticketId = requireTicketId(req.params.ticket);
    const thread = threadOn(req.params.thread, ticketId);
    if (!allowed(thread.channelId)) throw new HttpError(403, "That channel isn't available here.");
    const ts = await clientFor(email).post(thread.channelId, toSlackText(messageFrom(req.body)), thread.ts, req.body.broadcast === true);
    markRead(email, thread.id, ts);
    notify(ticketId);
    res.status(201).json({ ok: true });
  });

  app.post(`${api}/tickets/:ticket/threads/:thread/read`, (req, res) => {
    const thread = threadOn(req.params.thread, requireTicketId(req.params.ticket));
    if (!/^\d{10}\.\d{6}$/.test(String(req.body?.ts))) throw new HttpError(400, "That isn't a message.");
    markRead(req.agent!.email, thread.id, req.body.ts);
    res.json({ ok: true });
  });

  app.get(`${api}/tickets/:ticket/live`, (req, res) => {
    const ticketId = requireTicketId(req.params.ticket);
    res.set("Content-Type", "text/event-stream");
    res.write("event: ready\ndata: {}\n\n");
    const open = listeners.get(ticketId) ?? new Set();
    listeners.set(ticketId, open.add(res));
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    res.on("close", () => {
      clearInterval(ping);
      open.delete(res);
      if (!open.size && listeners.get(ticketId) === open) listeners.delete(ticketId);
    });
  });
}

export function validSignature(secret: string, timestamp = "", body: string, signature = "", now = Date.now()): boolean {
  if (!/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = Buffer.from(`v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`);
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
