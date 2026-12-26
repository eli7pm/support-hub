import { HttpError } from "@support-hub/core";

export type SlackMessage = { ts: string; user?: string; username?: string; text: string; reactions?: { name: string; count: number; users: string[] }[] };
export type SlackPerson = { id: string; name: string; email?: string; avatar?: string };

const reconnect = new Set(["invalid_auth", "token_revoked", "token_expired", "account_inactive", "not_authed", "missing_scope"]);

export class SlackClient {
  private token: string;
  private fetcher: typeof fetch;

  constructor(token: string, fetcher: typeof fetch) {
    this.token = token;
    this.fetcher = fetcher;
  }

  async call(method: string, params: Record<string, string> = {}): Promise<any> {
    return slackCall(this.fetcher, method, params, this.token);
  }

  async pages(method: string, key: string, params: Record<string, string> = {}): Promise<any[]> {
    const items: any[] = [];
    let cursor = "";
    do {
      const page = await this.call(method, { limit: "200", ...params, ...(cursor && { cursor }) });
      items.push(...page[key]);
      cursor = page.response_metadata?.next_cursor ?? "";
    } while (cursor);
    return items;
  }

  async channels(): Promise<{ id: string; name: string }[]> {
    const all = await this.pages("users.conversations", "channels", { types: "public_channel,private_channel", exclude_archived: "true" });
    return all.map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async people(): Promise<SlackPerson[]> {
    const all = await this.pages("users.list", "members");
    return all.filter((u) => !u.deleted && !u.is_bot && u.id !== "USLACKBOT").map(toPerson);
  }

  async groups(): Promise<{ id: string; handle: string }[]> {
    return (await this.call("usergroups.list")).usergroups.map((g: any) => ({ id: g.id, handle: g.handle }));
  }

  async emoji(): Promise<Record<string, string>> {
    return (await this.call("emoji.list")).emoji;
  }

  async replies(channel: string, ts: string): Promise<SlackMessage[]> {
    return this.pages("conversations.replies", "messages", { channel, ts });
  }

  async post(channel: string, text: string, threadTs?: string, broadcast = false): Promise<string> {
    return (await this.call("chat.postMessage", { channel, text, ...(threadTs && { thread_ts: threadTs }), ...(broadcast && { reply_broadcast: "true" }) })).ts;
  }

  async permalink(channel: string, ts: string): Promise<string> {
    return (await this.call("chat.getPermalink", { channel, message_ts: ts })).permalink;
  }
}

export async function slackCall(fetcher: typeof fetch, method: string, params: Record<string, string>, token?: string): Promise<any> {
  const response = await fetcher(`https://slack.com/api/${method}`, {
    method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: new URLSearchParams(params), signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 429) throw new HttpError(503, "Slack is busy. Try again in a minute.");
  if (!response.ok) throw new Error(`Slack ${method}: HTTP ${response.status}`);
  const data: any = await response.json();
  if (data.ok) return data;
  if (token && reconnect.has(data.error)) throw new HttpError(409, "Connect Slack again to continue.", "slack_reconnect");
  if (["channel_not_found", "not_in_channel", "thread_not_found"].includes(data.error)) throw new HttpError(404, "You can't open that Slack channel or thread.");
  throw new Error(`Slack ${method}: ${data.error}`);
}

export function toPerson(user: any): SlackPerson {
  return { id: user.id, name: user.profile?.display_name || user.real_name || user.name, email: user.profile?.email?.toLowerCase(), avatar: user.profile?.image_48 };
}
