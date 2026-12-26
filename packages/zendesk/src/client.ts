import { type Agent, type Comment, escapeHtml, HttpError, type Macro, type Ticket, type TicketChanges, type Tickets } from "@support-hub/core";
import { mentionPattern } from "@support-hub/core/shared";

export type ZendeskAccount = { subdomain: string; email: string; apiToken: string };
type User = { id: number; name: string; email: string; role: string; active: boolean; suspended: boolean };

export class ZendeskClient implements Tickets {
  private account: ZendeskAccount;
  private fetcher: typeof fetch;
  private agentList: { at: number; value: Promise<{ id: string; name: string }[]> } | undefined;

  constructor(account: ZendeskAccount, fetcher: typeof fetch) {
    this.account = account;
    this.fetcher = fetcher;
  }

  async userById(id: string): Promise<User> {
    return (await this.call("GET", `/users/${id}.json`)).user;
  }

  async findAgent(email: string): Promise<Agent | undefined> {
    const user = await this.agentUser(email);
    return user && { email: user.email.toLowerCase(), name: user.name };
  }

  agents(): Promise<{ id: string; name: string }[]> {
    if (this.agentList && Date.now() - this.agentList.at < 10 * 60_000) return this.agentList.value;
    const value = this.loadAgents();
    this.agentList = { at: Date.now(), value };
    value.catch(() => { this.agentList = undefined; });
    return value;
  }

  private async loadAgents(): Promise<{ id: string; name: string }[]> {
    const found: User[] = [];
    let after = "";
    do {
      const page = await this.call("GET", `/users.json?role[]=agent&role[]=admin&page[size]=100${after && `&page[after]=${encodeURIComponent(after)}`}`);
      found.push(...page.users);
      after = page.meta?.has_more ? page.meta.after_cursor : "";
    } while (after);
    return found.filter(isAgent).map((u) => ({ id: String(u.id), name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(id: string): Promise<Ticket> {
    const { ticket, users = [] } = await this.call("GET", `/tickets/${id}.json?include=users`);
    return this.toTicket(ticket, users);
  }

  async comments(id: string): Promise<Comment[]> {
    const comments: Comment[] = [];
    let path = `/tickets/${id}/comments.json?include=users&page[size]=100`;
    while (path) {
      const page = await this.call("GET", path);
      const users = new Map<number, User>(page.users.map((u: User) => [u.id, u]));
      for (const c of page.comments) {
        const author = users.get(c.author_id);
        comments.push({ id: String(c.id), author: author?.name ?? "Someone", fromAgent: isAgent(author), public: c.public, text: c.plain_body ?? c.body, createdAt: c.created_at });
      }
      path = page.meta?.has_more ? `/tickets/${id}/comments.json?include=users&page[size]=100&page[after]=${encodeURIComponent(page.meta.after_cursor)}` : "";
    }
    return comments;
  }

  async update(id: string, changes: TicketChanges, agentEmail: string): Promise<void> {
    const { note, mentions = [], fields, ...rest } = changes;
    const ticket: Record<string, unknown> = { ...rest };
    if (fields) ticket.custom_fields = Object.entries(fields).map(([fieldId, value]) => ({ id: Number(fieldId), value }));
    if (note) {
      const author = await this.agentUser(agentEmail);
      if (!author) throw new HttpError(403, "This account isn't an active agent.");
      ticket.comment = { ...(mentions.length ? { html_body: noteHtml(note, mentions.map((m) => m.name)) } : { body: note }), public: false, author_id: author.id };
      // Zendesk notifies followers about internal notes.
      if (mentions.length) ticket.followers = mentions.map((m) => ({ user_id: m.id, action: "put" }));
    }
    await this.call("PUT", `/tickets/${id}.json`, { ticket });
  }

  async create(input: { subject: string; text: string; requester: string }): Promise<Ticket> {
    const { ticket } = await this.call("POST", "/tickets.json", { ticket: { subject: input.subject, comment: { body: input.text }, requester: { email: input.requester, name: input.requester } } });
    return this.get(String(ticket.id));
  }

  async findByRequester(email: string): Promise<Ticket[]> {
    const query = new URLSearchParams({ query: `type:ticket requester:"${email.replace(/["\\]/g, "")}"`, sort_by: "updated_at", sort_order: "desc", per_page: "10", include: "tickets(users)" });
    const { results, users = [] } = await this.call("GET", `/search.json?${query}`);
    return results.map((t: any) => this.toTicket(t, users));
  }

  async macros(): Promise<Macro[]> {
    const { macros } = await this.call("GET", "/macros/active.json?page[size]=100");
    return macros.map((m: any) => ({ id: String(m.id), title: m.title }));
  }

  async macroText(ticketId: string, macroId: string): Promise<string> {
    const { result } = await this.call("GET", `/tickets/${ticketId}/macros/${macroId}/apply.json`);
    return result.ticket?.comment?.body ?? "";
  }

  private async agentUser(email: string): Promise<User | undefined> {
    const { users } = await this.call("GET", `/users/search.json?${new URLSearchParams({ query: `email:"${email.replace(/["\\]/g, "")}"` })}`);
    return users.find((u: User) => u.email?.toLowerCase() === email.toLowerCase() && isAgent(u));
  }

  private toTicket(t: any, users: User[]): Ticket {
    const user = (id: number | null) => users.find((u) => u.id === id);
    return {
      id: String(t.id), subject: t.subject, status: t.status, priority: t.priority, type: t.type, tags: t.tags ?? [],
      requester: user(t.requester_id)?.email ?? "", assignee: user(t.assignee_id)?.name ?? null,
      fields: Object.fromEntries((t.custom_fields ?? []).map((f: any) => [String(f.id), f.value === null ? null : String(f.value)])),
      url: `https://${this.account.subdomain}.zendesk.com/agent/tickets/${t.id}`,
    };
  }

  private async call(method: string, path: string, body?: unknown): Promise<any> {
    const { subdomain, email, apiToken } = this.account;
    const response = await this.fetcher(`https://${subdomain}.zendesk.com/api/v2${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Basic ${Buffer.from(`${email}/token:${apiToken}`).toString("base64")}`, "content-type": "application/json" },
    });
    if (response.status === 404) throw new HttpError(404, "Zendesk couldn't find that.");
    if (response.status === 422) throw new HttpError(422, "Zendesk didn't accept that change.");
    if (response.status === 429) throw new HttpError(503, "Zendesk is busy. Try again in a minute.");
    if (!response.ok) throw new Error(`Zendesk ${method} ${path.split("?")[0]}: HTTP ${response.status}`);
    return response.json();
  }
}

function noteHtml(note: string, names: string[]): string {
  return note.split(mentionPattern(names)).map((part, index) => (index % 2 ? `<strong>${escapeHtml(part)}</strong>` : escapeHtml(part))).join("").replaceAll("\n", "<br>");
}

export function isAgent(user: User | undefined): boolean {
  return Boolean(user && user.active !== false && !user.suspended && (user.role === "agent" || user.role === "admin"));
}
