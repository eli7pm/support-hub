import type { DatabaseSync } from "node:sqlite";

export type LogLevel = "info" | "warn" | "error";
export type LogSink = (line: Record<string, unknown>) => void;

const secretKey = /token|secret|password|authorization|cookie|api_?key/i;
const secretValue = /(xox[a-z]-[\w-]+|sk-ant-[\w-]+|Bearer\s+[\w.~+/=-]+)/g;

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.replace(secretValue, "[redacted]");
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (value instanceof Error) return { name: value.name, message: redact(value.message) };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, secretKey.test(k) ? "[redacted]" : redact(v, depth + 1)]));
}

export class Log {
  #db: DatabaseSync;
  #sink: LogSink;

  constructor(db: DatabaseSync, sink: LogSink = (line) => console.log(JSON.stringify(line))) {
    this.#db = db;
    this.#sink = sink;
  }

  write(level: LogLevel, event: string, details: Record<string, unknown> = {}): void {
    const line = { at: new Date().toISOString(), level, event, ...(redact(details) as object) };
    this.#sink(line);
    if (level !== "error") return;
    this.#db.prepare("INSERT INTO error_log (at, event, details) VALUES (?, ?, ?)").run(line.at, event, JSON.stringify(redact(details)));
    this.#db.prepare("DELETE FROM error_log WHERE at < ?").run(new Date(Date.now() - 30 * 86_400_000).toISOString());
  }

  info(event: string, details?: Record<string, unknown>) { this.write("info", event, details); }
  warn(event: string, details?: Record<string, unknown>) { this.write("warn", event, details); }
  error(event: string, details?: Record<string, unknown>) { this.write("error", event, details); }

  recentErrors(search = ""): { id: number; at: string; event: string; details: string }[] {
    return this.#db.prepare("SELECT id, at, event, details FROM error_log WHERE instr(lower(event || details), lower(?)) > 0 ORDER BY id DESC LIMIT 100").all(search) as any;
  }
}
