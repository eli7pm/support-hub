import type { DatabaseSync } from "node:sqlite";
import type { Agent } from "./types.ts";

export type Person = Agent & { signedInAt: string | null; lastSeenAt: string | null };

export class People {
  #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  seen(agent: Agent, signedIn = false): Agent {
    const now = new Date().toISOString();
    const email = agent.email.toLowerCase();
    this.#db.prepare(`INSERT INTO people (email, name, last_seen_at, signed_in_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (email) DO UPDATE SET name = excluded.name, last_seen_at = excluded.last_seen_at, signed_in_at = COALESCE(excluded.signed_in_at, signed_in_at)`)
      .run(email, agent.name, now, signedIn ? now : null);
    return { email, name: agent.name };
  }

  all(): Person[] {
    return this.#db.prepare("SELECT email, name, signed_in_at AS signedInAt, last_seen_at AS lastSeenAt FROM people ORDER BY name").all() as any;
  }
}
