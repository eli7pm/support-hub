import { createHash } from "node:crypto";
import { HttpError, type Plugin, requireText, requireTicketId, type TicketChanges } from "@support-hub/core";
import { findEmoji, mentionsIn, plainText } from "@support-hub/slack/text";

export type GmailOptions = {
  /** The Chrome extension's id. Sign-in codes are only ever sent to it. */
  extensionId: string;
};

const statuses = ["open", "pending", "hold", "solved"];
const priorities = ["low", "normal", "high", "urgent"];

export function gmail(options: GmailOptions): Plugin {
  if (!/^[a-p]{32}$/.test(options.extensionId)) throw new Error("That isn't a Chrome extension id.");
  return {
    name: "gmail",
    requires: ["tickets", "signIn"],
    setup(ctx) {
      const { app, db, vault } = ctx;
      db.exec("CREATE TABLE IF NOT EXISTS gmail_tickets (email TEXT NOT NULL, thread TEXT NOT NULL, ticket_id TEXT NOT NULL, PRIMARY KEY (email, thread))");
      const linked = (email: string, thread: string) => (db.prepare("SELECT ticket_id AS id FROM gmail_tickets WHERE email = ? AND thread = ?").get(email, thread) as { id: string } | undefined)?.id;
      const link = (email: string, thread: string, id: string) =>
        db.prepare("INSERT INTO gmail_tickets (email, thread, ticket_id) VALUES (?, ?, ?) ON CONFLICT (email, thread) DO UPDATE SET ticket_id = excluded.ticket_id").run(email, thread, id);

      app.get("/gmail/connect", async (req, res) => {
        const challenge = String(req.query.challenge ?? "");
        if (!/^[\w-]{43}$/.test(challenge)) throw new HttpError(400, "Start sign-in from the Gmail extension.");
        const user = ctx.service("signIn").user(req);
        if (!user) { res.redirect(ctx.service("signIn").url(`/gmail/connect?challenge=${challenge}`)); return; }
        const agent = await ctx.service("tickets").findAgent(user.email);
        if (!agent) throw new HttpError(403, "This account isn't an active agent.");
        res.redirect(`https://${options.extensionId}.chromiumapp.org/#code=${vault.sign("gmail-code", { ...agent, challenge }, 60)}`);
      });
      app.post("/gmail/token", (req, res) => {
        const code = vault.verify<{ email: string; name: string; challenge: string }>("gmail-code", String(req.body?.code ?? ""));
        const challenge = createHash("sha256").update(String(req.body?.verifier ?? "")).digest("base64url");
        if (!code || code.challenge !== challenge) throw new HttpError(401, "Sign-in expired. Try again.");
        res.json({ token: ctx.agentToken(ctx.people.seen({ email: code.email, name: code.name })) });
      });

      const api = "/api/gmail";
      app.use(api, ctx.requireAgent);
      app.get(`${api}/session`, (req, res) => { res.json({ agent: req.agent, features: ctx.features }); });
      app.get(`${api}/conversation`, async (req, res) => {
        const thread = requireText(req.query.thread, "A conversation", 200);
        const id = linked(req.agent!.email, thread);
        if (id) { res.json({ ticket: await ctx.service("tickets").get(id), matches: [] }); return; }
        const requester = typeof req.query.requester === "string" ? req.query.requester : "";
        res.json({ ticket: null, matches: requester ? await ctx.service("tickets").findByRequester(requester) : [] });
      });
      app.post(`${api}/conversation/link`, async (req, res) => {
        const thread = requireText(req.body?.thread, "A conversation", 200);
        const ticket = await ctx.service("tickets").get(requireTicketId(req.body.ticketId));
        link(req.agent!.email, thread, ticket.id);
        res.json({ ticket });
      });
      app.post(`${api}/conversation/ticket`, async (req, res) => {
        const thread = requireText(req.body?.thread, "A conversation", 200);
        if (linked(req.agent!.email, thread)) throw new HttpError(409, "This conversation already has a ticket.");
        const requester = requireText(req.body.requester, "The customer's email", 200);
        if (!/^[^\s@]+@[^\s@]+$/.test(requester)) throw new HttpError(400, "The customer's email isn't valid.");
        const ticket = await ctx.service("tickets").create({ subject: requireText(req.body.subject, "A subject", 300), text: requireText(req.body.text, "The email text", 60_000), requester });
        link(req.agent!.email, thread, ticket.id);
        res.status(201).json({ ticket });
      });

      app.get(`${api}/tickets/:ticket`, async (req, res) => {
        const id = requireTicketId(req.params.ticket);
        const [ticket, comments] = await Promise.all([ctx.service("tickets").get(id), ctx.service("tickets").comments(id)]);
        res.json({ ticket, notes: comments.filter((c) => !c.public).reverse() });
      });
      app.patch(`${api}/tickets/:ticket`, async (req, res) => {
        const id = requireTicketId(req.params.ticket);
        const changes = readChanges(req.body);
        await ctx.service("tickets").update(id, changes, req.agent!.email);
        res.json({ ticket: await ctx.service("tickets").get(id) });
      });
      app.post(`${api}/tickets/:ticket/notes`, async (req, res) => {
        const text = requireText(req.body?.text, "A note", 20_000);
        const wanted = mentionsIn(text).map((m) => m.id);
        const mentions = wanted.length ? (await ctx.service("tickets").agents()).filter((a) => wanted.includes(a.id)) : [];
        if (mentions.length < new Set(wanted).size) throw new HttpError(400, "You can only mention active agents.");
        const named = mentions.reduce((note, a) => note.replace(new RegExp(`@\\[[^\\]\\n]+\\]\\(${a.id}\\)`, "g"), () => `@${a.name}`), text);
        await ctx.service("tickets").update(requireTicketId(req.params.ticket), { note: plainText(named), mentions }, req.agent!.email);
        res.status(201).json({ ok: true });
      });
      app.get(`${api}/agents`, async (_req, res) => { res.json(await ctx.service("tickets").agents()); });
      app.get(`${api}/emoji`, (req, res) => { res.json(findEmoji(typeof req.query.q === "string" ? req.query.q.slice(0, 50) : "", {})); });
      app.get(`${api}/macros`, async (_req, res) => { res.json(await ctx.service("tickets").macros()); });
      app.get(`${api}/tickets/:ticket/macros/:macro`, async (req, res) => {
        res.json({ text: await ctx.service("tickets").macroText(requireTicketId(req.params.ticket), requireTicketId(req.params.macro)) });
      });
    },
  };
}

export function readChanges(body: any): TicketChanges {
  const changes: TicketChanges = {};
  if (body?.status !== undefined) {
    if (!statuses.includes(body.status)) throw new HttpError(400, "That status isn't available.");
    changes.status = body.status;
  }
  if (body?.priority !== undefined) {
    if (!priorities.includes(body.priority)) throw new HttpError(400, "That priority isn't available.");
    changes.priority = body.priority;
  }
  if (body?.tags !== undefined) {
    if (!Array.isArray(body.tags) || !body.tags.every((t: unknown) => typeof t === "string" && /^[^\s,]{1,80}$/.test(t))) throw new HttpError(400, "Tags can't contain spaces or commas.");
    changes.tags = body.tags;
  }
  if (!Object.keys(changes).length) throw new HttpError(400, "There's nothing to change.");
  return changes;
}
