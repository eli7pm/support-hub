import { get, search } from "node-emoji";

export type Part =
  | { type: "text" | "code" | "mention"; text: string }
  | { type: "link"; text: string; url: string }
  | { type: "emoji"; text: string; image?: string };

export type Directory = { people: Map<string, string>; groups: Map<string, string>; emoji: Record<string, string> };

const unescape = (text: string) => text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const token = /```([\s\S]+?)```|`([^`\n]+)`|<([^<>]+)>|:([\w+'-]+):/g;

export function parseSlackText(text: string, directory: Directory): Part[] {
  const parts: Part[] = [];
  const plain = (value: string) => { if (value) parts.push({ type: "text", text: unescape(value) }); };
  let last = 0;
  for (const match of text.matchAll(token)) {
    plain(text.slice(last, match.index));
    last = match.index + match[0].length;
    const code = match[1] ?? match[2];
    if (code !== undefined) parts.push({ type: "code", text: unescape(code) });
    else if (match[3] !== undefined) parts.push(bracket(match[3], directory));
    else parts.push(emojiPart(match[4]!, directory.emoji));
  }
  plain(text.slice(last));
  return parts;
}

export function emojiPart(name: string, custom: Record<string, string>): Part {
  const image = custom[name]?.startsWith("alias:") ? custom[custom[name]!.slice(6)] : custom[name];
  if (image?.startsWith("https://")) return { type: "emoji", text: `:${name}:`, image };
  const base = name.split("::")[0]!;
  return { type: "emoji", text: standardEmoji(base) ?? `:${name}:` };
}

const slackNames: Record<string, string> = { thumbsup: "+1", thumbsdown: "-1" };
const standardEmoji = (name: string) => get(slackNames[name] ?? name);
const common = ["+1", "eyes", "white_check_mark", "pray", "tada", "raised_hands", "warning", "bug"];

export function findEmoji(query: string, custom: Record<string, string>, limit = 8): { name: string; emoji: Part }[] {
  const wanted = query.toLowerCase();
  const names = wanted ? [...new Set([...Object.keys(custom), ...Object.keys(slackNames), ...search(wanted).map((e) => e.name)])].filter((name) => name.includes(wanted)) : common;
  return names.sort((a, b) => (wanted ? Number(b.startsWith(wanted)) - Number(a.startsWith(wanted)) || a.length - b.length : 0)).slice(0, limit).map((name) => ({ name, emoji: emojiPart(name, custom) }));
}

function bracket(inner: string, { people, groups }: Directory): Part {
  const [target, label] = inner.split("|") as [string, string?];
  if (target.startsWith("@")) return { type: "mention", text: `@${people.get(target.slice(1)) ?? label ?? "someone"}` };
  if (target.startsWith("#")) return { type: "mention", text: `#${label || "channel"}` };
  if (target.startsWith("!subteam^")) return { type: "mention", text: `@${groups.get(target.slice(9)) ?? label?.replace(/^@/, "") ?? "group"}` };
  if (target.startsWith("!")) return { type: "mention", text: `@${target.slice(1)}` };
  if (/^(https?:|mailto:)/.test(target)) return { type: "link", url: unescape(target), text: unescape(label ?? target) };
  return { type: "text", text: unescape(inner) };
}

// The composer sends mentions as @[Name](id); everything else is escaped, so typed markup stays text.
export function toSlackText(text: string): string {
  return text
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replace(/@\[[^\]\n]+\]\((here|channel|U[A-Z0-9]+|W[A-Z0-9]+|S[A-Z0-9]+)\)/g, (_all, id: string) =>
      id === "here" || id === "channel" ? `<!${id}>` : id.startsWith("S") ? `<!subteam^${id}>` : `<@${id}>`);
}

const mention = /@\[([^\]\n]+)\]\(([^)]+)\)/g;
export const mentionsIn = (text: string) => [...text.matchAll(mention)].map((m) => ({ name: m[1]!, id: m[2]! }));

export function plainText(text: string): string {
  return text.replace(mention, "@$1").replace(/:([\w+-]+):/g, (all, name: string) => standardEmoji(name) ?? all);
}

export function parsePermalink(link: string): { channelId: string; ts: string } | undefined {
  if (!URL.canParse(link)) return undefined;
  const url = new URL(link);
  const match = /^\/archives\/([CG][A-Z0-9]+)\/p(\d{10})(\d{6})$/.exec(url.pathname);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".slack.com") || !match) return undefined;
  const parent = url.searchParams.get("thread_ts");
  return { channelId: match[1]!, ts: parent && /^\d{10}\.\d{6}$/.test(parent) ? parent : `${match[2]}.${match[3]}` };
}
