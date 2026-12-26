import type { DatabaseSync } from "node:sqlite";
import type { Express, Request, RequestHandler } from "express";
import type { Vault } from "./crypto.ts";
import type { Log } from "./log.ts";
import type { People } from "./people.ts";

export type Agent = { email: string; name: string };

export type Ticket = {
  id: string; subject: string; status: string; priority: string | null; type: string | null; requester: string;
  assignee: string | null; tags: string[]; fields: Record<string, string | null>; url: string;
};
export type Comment = { id: string; author: string; fromAgent: boolean; public: boolean; text: string; createdAt: string };
export type TicketChanges = { status?: string; priority?: string; type?: string; tags?: string[]; fields?: Record<string, string>; note?: string; /** Agents named in the note as @Name. They get a notification. */ mentions?: { id: string; name: string }[] };
export type Macro = { id: string; title: string };

export interface Tickets {
  findAgent(email: string): Promise<Agent | undefined>;
  agents(): Promise<{ id: string; name: string }[]>;
  get(id: string): Promise<Ticket>;
  comments(id: string): Promise<Comment[]>;
  update(id: string, changes: TicketChanges, agentEmail: string): Promise<void>;
  create(input: { subject: string; text: string; requester: string }): Promise<Ticket>;
  findByRequester(email: string): Promise<Ticket[]>;
  macros(): Promise<Macro[]>;
  macroText(ticketId: string, macroId: string): Promise<string>;
}

export interface Chat {
  isConnected(email: string): boolean;
  connectUrl(email: string): string;
  disconnect(email: string): void;
  directMessage(from: string, to: string, text: string): Promise<void>;
  channels(email: string): Promise<{ id: string; name: string }[]>;
  teams(email: string): Promise<{ id: string; name: string }[]>;
}

export interface ChannelPolicy { allows(channelId: string): boolean }
/** Ids are "people" (anyone, by name), "here", "channel", or a team's id. */
export interface MentionPolicy { allows(id: string): boolean }
export interface SignIn { user(req: Request): Agent | undefined; url(returnTo: string): string }

export interface Services { tickets: Tickets; chat: Chat; channelPolicy: ChannelPolicy; mentionPolicy: MentionPolicy; signIn: SignIn }
export type ServiceName = keyof Services;

export interface HubContext {
  app: Express;
  baseUrl: string;
  /** This plugin's own database. Other plugins have theirs. */
  db: DatabaseSync;
  /** Encrypts and signs with keys only this plugin has. */
  vault: Vault;
  log: Log;
  people: People;
  fetch: typeof fetch;
  features: string[];
  provide<K extends ServiceName>(name: K, service: Services[K]): void;
  service<K extends ServiceName>(name: K): Services[K];
  optional<K extends ServiceName>(name: K): Services[K] | undefined;
  agentToken(agent: Agent): string;
  requireAgent: RequestHandler;
  onClose(work: () => void): void;
}

export interface Plugin {
  name: string;
  provides?: ServiceName[];
  requires?: ServiceName[];
  setup(ctx: HubContext): void;
}
