// Safe to use in the browser: no Node imports here.
export type { Comment, Macro, Ticket } from "./types.ts";

/** Finds @Name for the given names, longest first, so "@Sam Lee" isn't read as "@Sam". */
export const mentionPattern = (names: string[]) => new RegExp(`(@(?:${[...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))(?![\\w-])`, "g");
