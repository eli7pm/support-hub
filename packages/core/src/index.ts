import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import express, { type NextFunction, type Request, type Response } from "express";
import { Vault } from "./crypto.ts";
import { Log, type LogSink } from "./log.ts";
import { People } from "./people.ts";
import { openDatabase, pluginDatabasePath } from "./storage.ts";
import type { Agent, HubContext, Plugin, ServiceName, Services } from "./types.ts";

export * from "./types.ts";
export { redact, type LogSink } from "./log.ts";
export { Vault } from "./crypto.ts";
export type { Person } from "./people.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

declare global {
  namespace Express {
    interface Request { rawBody?: string; agent?: Agent; requestId?: string }
  }
}

export type HubOptions = {
  baseUrl: string;
  secret: string;
  plugins: Plugin[];
  /** Path of the SQLite file. Each plugin gets its own file next to it. Defaults to memory. */
  database?: string;
  fetch?: typeof fetch;
  log?: LogSink;
};

const AGENT_SESSION = "agent-session";
const AGENT_CHECK_MS = 5 * 60_000;

function checkPlugins(plugins: Plugin[]): void {
  const providers = new Map<ServiceName, string>();
  const names = new Set<string>();
  for (const plugin of plugins) {
    if (!/^[a-z][a-z0-9-]*$/.test(plugin.name)) throw new Error(`"${plugin.name}" can't be a plugin name. Use lowercase letters, numbers and dashes.`);
    if (names.has(plugin.name)) throw new Error(`The "${plugin.name}" plugin was added twice.`);
    names.add(plugin.name);
    for (const service of plugin.provides ?? []) {
      const other = providers.get(service);
      if (other) throw new Error(`Both "${other}" and "${plugin.name}" provide "${service}". Use one of them.`);
      providers.set(service, plugin.name);
    }
  }
  for (const plugin of plugins) {
    const missing = (plugin.requires ?? []).filter((s) => !providers.has(s));
    if (missing.length) throw new Error(`The "${plugin.name}" plugin needs a plugin that provides: ${missing.join(", ")}.`);
  }
}

export function createHub(options: HubOptions) {
  checkPlugins(options.plugins);
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  const vault = new Vault(options.secret);
  const database = options.database ?? ":memory:";
  const databases: DatabaseSync[] = [];
  const open = (path: string) => {
    const opened = openDatabase(path);
    databases.push(opened);
    return opened;
  };
  const db = open(database);
  db.exec(`
    CREATE TABLE IF NOT EXISTS people (email TEXT PRIMARY KEY, name TEXT NOT NULL, signed_in_at TEXT, last_seen_at TEXT);
    CREATE TABLE IF NOT EXISTS error_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, event TEXT NOT NULL, details TEXT NOT NULL);`);
  const log = new Log(db, options.log);
  const services: Partial<Services> = {};
  const closers: (() => void)[] = [];
  const agentChecks = new Map<string, number>();
  const app = express();
  app.disable("x-powered-by");
  app.disable("etag");

  const features = options.plugins.map((p) => p.name);
  const shared: Omit<HubContext, "db" | "vault"> = {
    app, baseUrl, log, people: new People(db), fetch: options.fetch ?? fetch, features,
    provide: (name, service) => { services[name] = service; },
    service: (name) => {
      const found = services[name];
      if (!found) throw new Error(`No plugin provides "${name}".`);
      return found as any;
    },
    optional: (name) => services[name] as any,
    agentToken: (agent) => vault.sign(AGENT_SESSION, { email: agent.email, name: agent.name }, 8 * 3600),
    requireAgent: async (req, _res, next) => {
      const session = vault.verify<Agent>(AGENT_SESSION, /^Bearer (.+)$/.exec(req.get("authorization") ?? "")?.[1]);
      if (!session) throw new HttpError(401, "Your session ended. Reload to sign in again.", "session_ended");
      const checkedAt = agentChecks.get(session.email) ?? 0;
      if (services.tickets && Date.now() - checkedAt > AGENT_CHECK_MS) {
        if (!(await services.tickets.findAgent(session.email))) throw new HttpError(403, "This account isn't an active agent.");
        agentChecks.set(session.email, Date.now());
      }
      req.agent = { email: session.email, name: session.name };
      next();
    },
    onClose: (work) => { closers.push(work); },
  };

  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set({
      "X-Request-Id": req.requestId, "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
      "Content-Security-Policy": contentSecurityPolicy("'none'"),
    });
    next();
  });
  app.use(express.json({ limit: "512kb", verify: (req, _res, buffer) => { (req as Request).rawBody = buffer.toString("utf8"); } }));
  app.use(express.urlencoded({ extended: false, limit: "64kb" }));
  app.get("/healthz", (_req, res) => { res.json({ ok: true, features }); });

  for (const plugin of options.plugins) {
    plugin.setup({ ...shared, features: [...features], db: open(pluginDatabasePath(database, plugin.name)), vault: new Vault(options.secret, plugin.name) });
  }

  app.use((_req, _res) => { throw new HttpError(404, "Not found."); });
  app.use((error: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    const expected = error instanceof HttpError;
    const status = expected ? error.status : error.type && error.status < 500 ? error.status : 502;
    if (status >= 500) log.error("request.failed", { requestId: req.requestId, method: req.method, path: req.path, user: req.agent?.email, error });
    res.status(status).json({ error: expected ? error.message : status < 500 ? "That request isn't valid." : "Something went wrong. Try again.", code: expected ? error.code : undefined, requestId: req.requestId });
  });

  let server: Server | undefined;
  return {
    app, features: [...features],
    listen: (port: number, host?: string) => new Promise<Server>((resolve, reject) => {
      server = host ? app.listen(port, host) : app.listen(port);
      server.once("listening", () => resolve(server!)).once("error", reject);
    }),
    close: async () => {
      closers.forEach((work) => work());
      if (server) await new Promise<void>((resolve) => { server!.close(() => resolve()); server!.closeAllConnections(); });
      databases.forEach((opened) => opened.close());
    },
  };
}

export function contentSecurityPolicy(frameAncestors: string, scripts = ""): string {
  return `default-src 'none'; script-src 'self' ${scripts}; style-src 'self'; connect-src 'self'; img-src 'self' https: data:; form-action 'self'; base-uri 'none'; frame-ancestors ${frameAncestors}`;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function requireText(value: unknown, name: string, max = 5000): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) throw new HttpError(400, `${name} is required.`);
  if (text.length > max) throw new HttpError(400, `${name} is too long (${max.toLocaleString("en-US")} characters at most).`);
  return text;
}

export function requireTicketId(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,18}$/.test(value)) throw new HttpError(400, "That isn't a ticket number.");
  return value;
}
