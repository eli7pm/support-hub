import { createHmac, generateKeyPairSync } from "node:crypto";
import { importPKCS8, SignJWT } from "jose";

export const zendeskAccount = { subdomain: "acme", email: "bot@acme.example", apiToken: "zendesk-token" };
export const slackApp = { clientId: "slack-client", clientSecret: "slack-secret", signingSecret: "signing-secret", teamId: "T1" };
export const googleApp = { clientId: "google-client", clientSecret: "google-secret" };
export const appAudience = "https://acme.zendesk.com/api/v2/apps/installations/1.json";
export const hubSecret = "test-only-secret-that-is-32-chars-long";
export const extensionId = "abcdefghijklmnopabcdefghijklmnop";
export const triageFields = [
  { key: "category", label: "Category", guidance: "What the customer needs help with.", target: { customField: "501" }, options: [{ value: "bug", label: "Bug" }, { value: "billing", label: "Billing" }, { value: "how_to", label: "How-to" }] },
  { key: "priority", label: "Priority", guidance: "Urgent only when work has stopped.", target: "priority" as const, options: [{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }] },
];

const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
export const appPublicKey = keys.publicKey;

export async function zendeskToken(userId: number, audience = appAudience): Promise<string> {
  return new SignJWT().setProtectedHeader({ alg: "RS256" }).setIssuer("acme.zendesk.com").setAudience(audience)
    .setSubject(`https://acme.zendesk.com/api/v2/users/${userId}.json`).setIssuedAt().setExpirationTime("2m").sign(await importPKCS8(keys.privateKey, "RS256"));
}

export function signSlackEvent(event: Record<string, unknown>, options: { secret?: string; teamId?: string } = {}) {
  const body = JSON.stringify({ type: "event_callback", team_id: options.teamId ?? "T1", event });
  const timestamp = String(Math.floor(Date.now() / 1000));
  return { body, headers: { "content-type": "application/json", "x-slack-request-timestamp": timestamp, "x-slack-signature": `v0=${createHmac("sha256", options.secret ?? slackApp.signingSecret).update(`v0:${timestamp}:${body}`).digest("hex")}` } };
}

type Message = { ts: string; user: string; text: string; reactions?: { name: string; count: number; users: string[] }[] };

const fromHtml = (html: string) => html.replaceAll("<br>", "\n").replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_all, code) => String.fromCharCode(Number(code)));

/** Stands in for Slack, Zendesk, Google and Claude. A call it doesn't know fails with 599. */
export class FakeWorld {
  calls: { method: string; url: string; body: any }[] = [];
  failing = new Set<string>();
  slackUsers = [
    { id: "U1", name: "sam", real_name: "Sam Rivera", profile: { display_name: "Sam", email: "sam@acme.example" } },
    { id: "U2", name: "priya", real_name: "Priya Shah", profile: { display_name: "Priya", email: "priya@acme.example" } },
    { id: "U3", name: "lena", real_name: "Lena Ortiz", profile: { display_name: "Lena", email: "lena@acme.example" } },
  ];
  channels = [{ id: "C1", name: "engineering-help" }, { id: "C2", name: "billing" }];
  messages = new Map<string, Message[]>();
  directMessages: { to: string; text: string }[] = [];
  zendeskUsers: any[] = [
    { id: 1, name: "Sam Rivera", email: "sam@acme.example", role: "agent", active: true, suspended: false },
    { id: 2, name: "Lena Ortiz", email: "lena@acme.example", role: "admin", active: true, suspended: false },
    { id: 90, name: "Jordan Lee", email: "jordan@customer.example", role: "end-user", active: true, suspended: false },
  ];
  tickets: any[] = [{ id: 1042, subject: "Export stops at 80%", status: "open", priority: null, type: null, requester_id: 90, assignee_id: 1, tags: ["export"], custom_fields: [{ id: 501, value: null }] }];
  comments = new Map<number, any[]>([[1042, [{ id: 1, author_id: 90, public: true, plain_body: "Our monthly export stops at 80% on big reports. Can you help?", created_at: "2026-01-05T09:00:00Z" }]]]);
  claudeAnswer: (request: any) => { stop_reason?: string; text: string } = () => ({
    text: JSON.stringify({ category: { value: "bug", reason: "The export fails partway through." }, priority: { value: "high", reason: "A monthly process is blocked." } }),
  });
  private clock = Math.floor(Date.now() / 1000);
  private counter = 0;

  nextTs(): string {
    this.counter += 1;
    return `${this.clock}.${String(this.counter).padStart(6, "0")}`;
  }

  addReply(channel: string, threadTs: string, user: string, text: string): Message {
    const message = { ts: this.nextTs(), user, text };
    this.messages.get(`${channel}:${threadTs}`)!.push(message);
    return message;
  }

  fetch = (async (input: any, init: any = {}) => {
    const url = new URL(typeof input === "string" ? input : (input.url ?? String(input)));
    const raw = init.body;
    const body = raw instanceof URLSearchParams ? Object.fromEntries(raw) : typeof raw === "string" ? JSON.parse(raw) : undefined;
    const headers = new Headers(init.headers);
    this.calls.push({ method: init.method ?? "GET", url: url.toString(), body });
    if (this.failing.has(url.hostname)) return Response.json({ error: "down" }, { status: 500 });
    const result = url.hostname === "slack.com" ? this.slack(url.pathname.slice(5), body ?? {}, headers)
      : url.hostname === "acme.zendesk.com" ? this.zendesk(init.method ?? "GET", url, body)
      : url.hostname.endsWith("googleapis.com") ? this.google(url, body, headers)
      : url.hostname === "api.anthropic.com" ? this.claude(body) : undefined;
    return result ?? Response.json({ error: `No fake for ${url}` }, { status: 599 });
  }) as typeof fetch;

  private slack(method: string, p: any, headers: Headers): Response | undefined {
    const ok = (data: object = {}) => Response.json({ ok: true, ...data });
    const fail = (error: string) => Response.json({ ok: false, error });
    if (method === "oauth.v2.access") {
      const user = this.slackUsers.find((u) => u.profile.email === p.code);
      return user ? ok({ team: { id: "T1" }, authed_user: { id: user.id, access_token: `xoxp-${user.id}` } }) : fail("invalid_code");
    }
    const me = this.slackUsers.find((u) => headers.get("authorization") === `Bearer xoxp-${u.id}`);
    if (!me) return fail("invalid_auth");
    const thread = this.messages.get(`${p.channel}:${p.ts}`);
    switch (method) {
      case "users.info": return ok({ user: this.slackUsers.find((u) => u.id === p.user) });
      case "users.list": return ok({ members: this.slackUsers });
      case "usergroups.list": return ok({ usergroups: [{ id: "S1", handle: "on-call" }, { id: "S2", handle: "billing-team" }] });
      case "emoji.list": return ok({ emoji: { shipit: "https://emoji.example/shipit.png" } });
      case "users.conversations": return ok({ channels: this.channels });
      case "conversations.replies": return thread ? ok({ messages: thread }) : fail("thread_not_found");
      case "chat.getPermalink": return ok({ permalink: `https://acme.slack.com/archives/${p.channel}/p${p.message_ts.replace(".", "")}` });
      case "conversations.open": return ok({ channel: { id: `D-${p.users}` } });
      case "chat.postMessage": {
        if (p.channel.startsWith("D-")) { this.directMessages.push({ to: p.channel.slice(2), text: p.text }); return ok({ ts: this.nextTs() }); }
        const message = { ts: this.nextTs(), user: me.id, text: p.text };
        if (p.thread_ts) this.messages.get(`${p.channel}:${p.thread_ts}`)!.push(message);
        else this.messages.set(`${p.channel}:${message.ts}`, [message]);
        return ok({ ts: message.ts });
      }
    }
    return undefined;
  }

  private zendesk(method: string, url: URL, body: any): Response | undefined {
    const path = url.pathname.replace("/api/v2", "").replace(/\.json$/, "");
    const missing = () => Response.json({}, { status: 404 });
    if (path === "/users/search") return Response.json({ users: this.zendeskUsers.filter((u) => `email:"${u.email}"` === url.searchParams.get("query")) });
    if (path === "/users") return Response.json({ users: this.zendeskUsers.filter((u) => url.searchParams.getAll("role[]").includes(u.role)), meta: { has_more: false } });
    if (path === "/macros/active") return Response.json({ macros: [{ id: 7, title: "Ask for a sample file" }] });
    if (path === "/search") {
      const requester = this.zendeskUsers.find((u) => url.searchParams.get("query")!.includes(`"${u.email}"`));
      return Response.json({ results: this.tickets.filter((t) => requester && t.requester_id === requester.id), users: this.zendeskUsers });
    }
    if (path === "/tickets" && method === "POST") {
      const { subject, comment, requester } = body.ticket;
      let user = this.zendeskUsers.find((u) => u.email === requester.email);
      if (!user) this.zendeskUsers.push((user = { id: 91 + this.zendeskUsers.length, name: requester.name, email: requester.email, role: "end-user", active: true, suspended: false }));
      const ticket = { id: 1043 + this.tickets.length, subject, status: "new", priority: null, type: null, requester_id: user.id, assignee_id: null, tags: [], custom_fields: [{ id: 501, value: null }] };
      this.tickets.push(ticket);
      this.comments.set(ticket.id, [{ id: 1, author_id: user.id, public: true, plain_body: comment.body, created_at: new Date().toISOString() }]);
      return Response.json({ ticket }, { status: 201 });
    }
    const user = /^\/users\/(\d+)$/.exec(path);
    if (user) { const found = this.zendeskUsers.find((u) => u.id === Number(user[1])); return found ? Response.json({ user: found }) : missing(); }
    const match = /^\/tickets\/(\d+)(\/.*)?$/.exec(path);
    if (!match) return undefined;
    const ticket = this.tickets.find((t) => t.id === Number(match[1]));
    if (!ticket) return missing();
    if (match[2] === "/comments") return Response.json({ comments: this.comments.get(ticket.id), users: this.zendeskUsers, meta: { has_more: false } });
    if (match[2] === "/macros/7/apply") return Response.json({ result: { ticket: { comment: { body: "Hi! Could you send us a file that shows the problem?" } } } });
    if (match[2]) return undefined;
    if (method === "PUT") {
      const { comment, custom_fields: fields = [], ...rest } = body.ticket;
      Object.assign(ticket, rest);
      for (const field of fields) Object.assign(ticket.custom_fields.find((f: any) => f.id === field.id) ?? {}, field);
      if (comment) this.comments.get(ticket.id)!.push({ id: Date.now(), author_id: comment.author_id, public: comment.public, plain_body: comment.body ?? fromHtml(comment.html_body), html_body: comment.html_body, created_at: new Date().toISOString() });
    }
    return Response.json({ ticket, users: this.zendeskUsers });
  }

  private google(url: URL, body: any, headers: Headers): Response {
    if (url.pathname === "/token") return Response.json({ access_token: `google-${body.code}` });
    const email = headers.get("authorization")!.replace("Bearer google-", "");
    return Response.json({ email, email_verified: !email.startsWith("unverified"), name: this.slackUsers.find((u) => u.profile.email === email)?.real_name ?? email });
  }

  private claude(request: any): Response {
    const { text, stop_reason = "end_turn" } = this.claudeAnswer(request);
    return Response.json({ id: "msg_1", type: "message", role: "assistant", model: request.model, content: [{ type: "text", text }], stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
  }
}
