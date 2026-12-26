import { mkdirSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { constants, DatabaseSync } from "node:sqlite";

export function pluginDatabasePath(database: string, plugin: string): string {
  if (database === ":memory:") return database;
  const { dir, name, ext } = parse(database);
  return join(dir, `${name}.${plugin}${ext}`);
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  // Stops SQL in one database from opening another one.
  db.setAuthorizer((action) => (action === constants.SQLITE_ATTACH ? constants.SQLITE_DENY : constants.SQLITE_OK));
  return db;
}
