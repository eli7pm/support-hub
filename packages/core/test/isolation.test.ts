import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHub, type HubContext } from "@support-hub/core";
import { hubSecret } from "@support-hub/testing";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "support-hub-")); });
afterEach(() => rmSync(dir, { recursive: true }));

function start(database?: string) {
  const contexts: Record<string, HubContext> = {};
  const plugin = (name: string) => ({ name, setup: (ctx: HubContext) => { contexts[name] = ctx; } });
  const hub = createHub({ baseUrl: "http://hub.test", secret: hubSecret, database, log: () => {}, plugins: [plugin("one"), plugin("two")] });
  return { hub, one: contexts.one!, two: contexts.two! };
}

describe.each(["memory", "files"])("plugin storage in %s", (kind) => {
  const open = () => start(kind === "files" ? join(dir, "hub.db") : undefined);

  it("keeps each plugin's tables to itself, even with the same name", async () => {
    const { hub, one, two } = open();
    one.db.exec("CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('private')");
    expect(() => two.db.prepare("SELECT * FROM notes").all()).toThrow("no such table");
    two.db.exec("CREATE TABLE notes (text TEXT)");
    expect(two.db.prepare("SELECT * FROM notes").all()).toEqual([]);
    expect(() => one.db.prepare("SELECT * FROM people").all()).toThrow("no such table");
    await hub.close();
  });
  it("can't decrypt or reuse what another plugin made", async () => {
    const { hub, one, two } = open();
    const secret = one.vault.encrypt("token");
    expect(one.vault.decrypt(secret)).toBe("token");
    expect(() => two.vault.decrypt(secret)).toThrow();
    const signed = one.vault.sign("link", { email: "a@b.c" }, 60);
    expect(one.vault.verify("link", signed)).toBeDefined();
    expect(two.vault.verify("link", signed)).toBeUndefined();
    await hub.close();
  });
});

it("can't open another plugin's file with SQL", async () => {
  const { hub, one, two } = start(join(dir, "hub.db"));
  one.db.exec("CREATE TABLE notes (text TEXT)");
  expect(existsSync(join(dir, "hub.one.db"))).toBe(true);
  for (const file of ["hub.db", "hub.one.db"]) expect(() => two.db.exec(`ATTACH '${join(dir, file)}' AS other`)).toThrow("not authorized");
  await hub.close();
});

it("keeps data and keys after a restart", async () => {
  const first = start(join(dir, "hub.db"));
  first.one.db.exec("CREATE TABLE notes (text TEXT)");
  first.one.db.prepare("INSERT INTO notes VALUES (?)").run(first.one.vault.encrypt("still here"));
  await first.hub.close();
  const second = start(join(dir, "hub.db"));
  const { text } = second.one.db.prepare("SELECT text FROM notes").get() as { text: string };
  expect(second.one.vault.decrypt(text)).toBe("still here");
  await second.hub.close();
});

it("doesn't hand out databases, keys or the secret", async () => {
  const { hub, one } = start();
  expect(Object.keys(hub).sort()).toEqual(["app", "close", "features", "listen"]);
  const { db: _own, app: _app, ...rest } = one;
  const values = Object.values(rest).flatMap((v) => (v && typeof v === "object" ? [v, ...Object.values(v)] : [v]));
  expect(values.some((v) => v instanceof DatabaseSync)).toBe(false);
  expect(values).not.toContain(hubSecret);
  await hub.close();
});

it("refuses plugin names that could point at another file", () => {
  for (const name of ["../one", "One", "", "a.b"]) expect(() => createHub({ baseUrl: "http://hub.test", secret: hubSecret, plugins: [{ name, setup: () => {} }] })).toThrow("can't be a plugin name");
});
