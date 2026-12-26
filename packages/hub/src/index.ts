import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import express, { type Request, type RequestHandler } from "express";
import { type Agent, contentSecurityPolicy, HttpError, type Plugin, requireText } from "@support-hub/core";

export type HubPageOptions = {
  google: { clientId: string; clientSecret: string; authorizeUrl?: string };
  /** Only people with an email at these domains can sign in. */
  allowedDomains: string[];
  /** The first admins. Only read while there are no admins yet; list at least two. */
  adminEmails: string[];
  /** The first allowed Slack channels. Only read the first time the hub starts; after that, admins manage the list. */
  allowedChannels?: { id: string; name: string }[];
  /** Who agents can mention at first: "people", "here", "channel" or team ids. Starts with people only, and admins manage it after that. */
  allowedMentions?: { id: string; name: string }[];
  /** Folder with your own hub.js and hub.css, served in place of the built-in page. */
  assetsDir?: string;
};

const MIN_ADMINS = 2;
const publicDir = fileURLToPath(new URL("../public", import.meta.url));

export function hub(options: HubPageOptions): Plugin {
  const domains = options.allowedDomains.map((d) => d.toLowerCase());
  const seeds = [...new Set(options.adminEmails.map((e) => e.toLowerCase()))];
  if (!domains.length) throw new Error("List at least one allowed domain.");
  if (seeds.length < MIN_ADMINS) throw new Error(`List at least ${MIN_ADMINS} admin emails.`);
  const firstChannels = options.allowedChannels ?? [];
  const badChannel = firstChannels.find((c) => !/^[CG][A-Z0-9]+$/.test(c.id));
  if (badChannel) throw new Error(`"${badChannel.id}" isn't a Slack channel id.`);
  const firstMentions = options.allowedMentions ?? [{ id: "people", name: "people" }];
  const badMention = firstMentions.find((m) => !/^(people|here|channel|S[A-Z0-9]+)$/.test(m.id));
  if (badMention) throw new Error(`"${badMention.id}" isn't something agents can mention.`);
  const inDomain = (email: string) => domains.includes(email.split("@")[1] ?? "");

  return {
    name: "hub",
    provides: ["signIn", "channelPolicy", "mentionPolicy"],
    setup(ctx) {
      const { app, db, vault, log, people } = ctx;
      const secure = ctx.baseUrl.startsWith("https:");
      const redirectUri = `${ctx.baseUrl}/auth/google/callback`;
      db.exec(`
        CREATE TABLE IF NOT EXISTS admins (email TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS allowed_channels (id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS allowed_mentions (id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS invites (email TEXT PRIMARY KEY, invited_by TEXT NOT NULL, sent_at TEXT NOT NULL, delivered INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS setup_done (step TEXT PRIMARY KEY);`);
      const admins = () => (db.prepare("SELECT email FROM admins").all() as { email: string }[]).map((a) => a.email);
      const addAdmin = (email: string) => db.prepare("INSERT OR IGNORE INTO admins (email) VALUES (?)").run(email);
      if (!admins().length) seeds.forEach(addAdmin);

      for (const [step, items] of [["channels", firstChannels], ["mentions", firstMentions]] as const) {
        if (!db.prepare("INSERT OR IGNORE INTO setup_done (step) VALUES (?)").run(step).changes) continue;
        for (const { id, name } of items) db.prepare(`INSERT OR IGNORE INTO allowed_${step} (id, name) VALUES (?, ?)`).run(id, name);
      }

      const signedIn = (req: Request) => vault.verify<Agent>("hub-session", readCookie(req, "hub_session"));
      ctx.provide("signIn", { user: signedIn, url: (returnTo) => `/auth/google?return=${encodeURIComponent(returnTo)}` });
      ctx.provide("channelPolicy", { allows: (id) => db.prepare("SELECT 1 FROM allowed_channels WHERE id = ?").get(id) !== undefined });
      ctx.provide("mentionPolicy", { allows: (id) => db.prepare("SELECT 1 FROM allowed_mentions WHERE id = ?").get(id) !== undefined });

      app.use("/hub/assets", express.static(options.assetsDir ?? publicDir, { index: false }));
      app.get("/", (_req, res) => {
        res.set("Content-Security-Policy", contentSecurityPolicy("'none'"));
        res.type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Support Hub</title><link rel="stylesheet" href="/hub/assets/hub.css"></head><body><div id="root"></div><script type="module" src="/hub/assets/hub.js"></script></body></html>`);
      });

      app.get("/auth/google", (req, res) => {
        const nonce = randomBytes(16).toString("base64url");
        res.cookie("google_oauth", nonce, { httpOnly: true, sameSite: "lax", secure, maxAge: 600_000, path: "/auth/google" });
        const url = new URL(options.google.authorizeUrl ?? "https://accounts.google.com/o/oauth2/v2/auth");
        url.search = new URLSearchParams({ client_id: options.google.clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state: vault.sign("google-state", { nonce, returnTo: safeReturn(req.query.return) }, 600) }).toString();
        res.redirect(url.toString());
      });

      app.get("/auth/google/callback", async (req, res) => {
        const state = vault.verify<{ nonce: string; returnTo: string }>("google-state", String(req.query.state ?? ""));
        if (!state || state.nonce !== readCookie(req, "google_oauth")) throw new HttpError(400, "This sign-in has expired. Try again.");
        const grant = await googleJson(ctx.fetch, "https://oauth2.googleapis.com/token", {
          method: "POST", body: new URLSearchParams({ client_id: options.google.clientId, client_secret: options.google.clientSecret, code: String(req.query.code ?? ""), grant_type: "authorization_code", redirect_uri: redirectUri }),
        });
        const profile = await googleJson(ctx.fetch, "https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${grant.access_token}` } });
        const email = String(profile.email ?? "").toLowerCase();
        if (profile.email_verified !== true || !inDomain(email)) {
          log.warn("hub.sign_in_refused", { email });
          throw new HttpError(403, "Use your work Google account.");
        }
        const agent = people.seen({ email, name: profile.name ?? email }, true);
        res.cookie("hub_session", vault.sign("hub-session", agent, 12 * 3600), { httpOnly: true, sameSite: "lax", secure, maxAge: 12 * 3600_000 });
        log.info("hub.signed_in", { email });
        res.redirect(state.returnTo);
      });

      const api = "/app";
      app.use(api, (req, _res, next) => {
        const agent = signedIn(req);
        if (!agent) throw new HttpError(401, "Sign in to continue.", "signed_out");
        // Other sites can't add this header, so they can't act for someone who is signed in.
        if (req.method !== "GET" && req.get("x-support-hub") !== "1") throw new HttpError(403, "That request didn't come from Support Hub.");
        req.agent = { email: agent.email, name: agent.name };
        next();
      });
      const requireAdmin: RequestHandler = (req, _res, next) => {
        if (!admins().includes(req.agent!.email)) throw new HttpError(403, "Only admins can do that.");
        next();
      };

      app.get(`${api}/me`, (req, res) => {
        const { email, name } = req.agent!;
        const chat = ctx.optional("chat");
        const connected = chat?.isConnected(email) ?? false;
        res.json({ email, name, admin: admins().includes(email), features: ctx.features, slack: chat ? { connected, connectUrl: chat.connectUrl(email) } : null });
      });
      app.post(`${api}/sign-out`, (_req, res) => { res.clearCookie("hub_session", { httpOnly: true, sameSite: "lax", secure }); res.json({ ok: true }); });
      app.post(`${api}/slack/disconnect`, (req, res) => {
        ctx.service("chat").disconnect(req.agent!.email);
        log.info("slack.disconnected", { email: req.agent!.email });
        res.json({ ok: true });
      });

      app.get(`${api}/people`, requireAdmin, (_req, res) => {
        const adminEmails = admins();
        const invites = db.prepare("SELECT email, invited_by AS invitedBy, sent_at AS sentAt, delivered FROM invites").all() as { email: string; delivered: number }[];
        const known = people.all();
        const rows = [...known, ...[...new Set([...invites.map((i) => i.email), ...adminEmails])].filter((e) => !known.some((p) => p.email === e)).map((email) => ({ email, name: email, signedInAt: null, lastSeenAt: null }))];
        res.json(rows.map((p) => {
          const invite = invites.find((i) => i.email === p.email);
          const slack = ctx.optional("chat")?.isConnected(p.email) ?? false;
          return { ...p, admin: adminEmails.includes(p.email), invited: Boolean(invite), delivered: Boolean(invite?.delivered), status: slack ? "Slack connected" : p.signedInAt ? "Signed in" : p.lastSeenAt ? "Opened the sidebar" : invite ? "Invited" : "Not joined" };
        }));
      });

      app.post(`${api}/invites`, requireAdmin, async (req, res) => {
        const email = requireText(req.body?.email, "An email", 200).toLowerCase();
        if (!/^[^\s@]+@[^\s@]+$/.test(email) || !inDomain(email)) throw new HttpError(400, `Use an email at ${domains.join(" or ")}.`);
        const chat = ctx.optional("chat");
        let delivered = false;
        let problem: string | undefined;
        if (chat?.isConnected(req.agent!.email)) {
          try {
            await chat.directMessage(req.agent!.email, email, `You're invited to Support Hub. Sign in and connect Slack here: ${ctx.baseUrl}`);
            delivered = true;
          } catch (error) {
            if (!(error instanceof HttpError)) throw error;
            problem = error.message;
          }
        }
        db.prepare("INSERT INTO invites (email, invited_by, sent_at, delivered) VALUES (?, ?, ?, ?) ON CONFLICT (email) DO UPDATE SET invited_by = excluded.invited_by, sent_at = excluded.sent_at, delivered = excluded.delivered")
          .run(email, req.agent!.email, new Date().toISOString(), Number(delivered));
        if (req.body.admin === true) addAdmin(email);
        log.info("hub.invited", { by: req.agent!.email, email, admin: req.body.admin === true });
        res.status(201).json({ delivered, problem, link: ctx.baseUrl });
      });
      const removeAdmin = (email: string) => {
        const current = admins();
        if (!current.includes(email)) return;
        if (current.length <= MIN_ADMINS) throw new HttpError(409, `Support Hub needs at least ${MIN_ADMINS} admins.`);
        db.prepare("DELETE FROM admins WHERE email = ?").run(email);
      };
      app.delete(`${api}/invites/:email`, requireAdmin, (req, res) => {
        const email = String(req.params.email).toLowerCase();
        if (!people.all().some((p) => p.email === email)) removeAdmin(email);
        db.prepare("DELETE FROM invites WHERE email = ?").run(email);
        log.info("hub.invite_revoked", { by: req.agent!.email, email });
        res.json({ ok: true });
      });
      app.put(`${api}/admins/:email`, requireAdmin, (req, res) => {
        const email = String(req.params.email).toLowerCase();
        const known = people.all().some((p) => p.email === email) || db.prepare("SELECT 1 FROM invites WHERE email = ?").get(email);
        if (!known) throw new HttpError(400, "Invite this person first.");
        addAdmin(email);
        log.info("hub.admin_added", { by: req.agent!.email, email });
        res.json({ ok: true });
      });
      app.delete(`${api}/admins/:email`, requireAdmin, (req, res) => {
        const email = String(req.params.email).toLowerCase();
        removeAdmin(email);
        log.info("hub.admin_removed", { by: req.agent!.email, email });
        res.json({ ok: true });
      });

      app.get(`${api}/channels`, requireAdmin, async (req, res) => {
        const chat = ctx.optional("chat");
        res.json({
          allowed: db.prepare("SELECT id, name FROM allowed_channels ORDER BY name").all(),
          available: chat?.isConnected(req.agent!.email) ? await chat.channels(req.agent!.email) : [],
        });
      });
      app.put(`${api}/channels/:id`, requireAdmin, async (req, res) => {
        const channel = (await ctx.service("chat").channels(req.agent!.email)).find((c) => c.id === req.params.id);
        if (!channel) throw new HttpError(404, "Join that channel in Slack first.");
        db.prepare("INSERT OR REPLACE INTO allowed_channels (id, name) VALUES (?, ?)").run(channel.id, channel.name);
        log.info("hub.channel_allowed", { by: req.agent!.email, channel: channel.name });
        res.json({ ok: true });
      });
      app.delete(`${api}/channels/:id`, requireAdmin, (req, res) => {
        db.prepare("DELETE FROM allowed_channels WHERE id = ?").run(String(req.params.id));
        log.info("hub.channel_removed", { by: req.agent!.email, channel: req.params.id });
        res.json({ ok: true });
      });
      const mentionable = async (email: string) => {
        const chat = ctx.optional("chat");
        const teams = chat?.isConnected(email) ? await chat.teams(email) : [];
        return [...["people", "here", "channel"].map((id) => ({ id, name: id })), ...teams];
      };
      app.get(`${api}/mentions`, requireAdmin, async (req, res) => {
        res.json({ allowed: db.prepare("SELECT id, name FROM allowed_mentions ORDER BY name").all(), available: await mentionable(req.agent!.email) });
      });
      app.put(`${api}/mentions/:id`, requireAdmin, async (req, res) => {
        const item = (await mentionable(req.agent!.email)).find((m) => m.id === req.params.id);
        if (!item) throw new HttpError(404, "That team isn't in Slack.");
        db.prepare("INSERT OR REPLACE INTO allowed_mentions (id, name) VALUES (?, ?)").run(item.id, item.name);
        log.info("hub.mention_allowed", { by: req.agent!.email, mention: item.name });
        res.json({ ok: true });
      });
      app.delete(`${api}/mentions/:id`, requireAdmin, (req, res) => {
        db.prepare("DELETE FROM allowed_mentions WHERE id = ?").run(String(req.params.id));
        log.info("hub.mention_removed", { by: req.agent!.email, mention: req.params.id });
        res.json({ ok: true });
      });
      app.get(`${api}/errors`, requireAdmin, (req, res) => { res.json(log.recentErrors(typeof req.query.search === "string" ? req.query.search : "")); });
    },
  };
}

export function safeReturn(value: unknown): string {
  return typeof value === "string" && /^\/(?![/\\])[^\\\s]*$/.test(value) ? value : "/";
}

function readCookie(req: Request, name: string): string | undefined {
  const pair = (req.get("cookie") ?? "").split("; ").find((c) => c.startsWith(`${name}=`));
  return pair && decodeURIComponent(pair.slice(name.length + 1));
}

async function googleJson(fetcher: typeof fetch, url: string, init: RequestInit): Promise<any> {
  const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new HttpError(400, "Google sign-in failed. Try again.");
  return response.json();
}
