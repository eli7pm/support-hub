import { useLayoutEffect, useRef, useState } from "react";
import { Button, Checkbox, Problem, Textarea, useAction, useLoad } from "@support-hub/ui";
import type { Part } from "../src/text.ts";

export type Mention = { id: string; name: string; kind: "person" | "group" };

export function serializeMentions(text: string, picked: Mention[]): string {
  const byName = new Map(picked.map((m) => [m.name, m]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!names.length) return text;
  return text.replace(new RegExp(`(^|\\s)@(${names.join("|")})(?![\\w-])`, "g"), (_all, before: string, name: string) => `${before}@[${name.replace(/[[\]]/g, "")}](${byName.get(name)!.id})`);
}

export type EmojiMatch = { name: string; emoji: Extract<Part, { type: "emoji" }> };
type Lookup = { sign: "@" | ":"; query: string };

function lookupAt(before: string): Lookup | undefined {
  // Names can have spaces, so an emoji typed after a mention has to win.
  const emoji = /(?:^|\s):([\w+-]{0,30})$/.exec(before);
  if (emoji) return { sign: ":", query: emoji[1]! };
  const mention = /(?:^|\s)@([^@\n]{0,40})$/.exec(before);
  return mention ? { sign: "@", query: mention[1]! } : undefined;
}

type ComposerProps = { label: string; button: string; mentions: Mention[]; findEmoji(query: string): Promise<EmojiMatch[]>; broadcast?: boolean; onSend(text: string, broadcast: boolean): Promise<unknown> };

export function Composer({ label, button, mentions, findEmoji, onSend, broadcast }: ComposerProps) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mention[]>([]);
  const [lookup, setLookup] = useState<Lookup>();
  const [also, setAlso] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number>(undefined);
  const { busy, problem, run } = useAction();
  const emoji = useLoad(async () => (lookup?.sign === ":" ? { query: lookup.query, found: await findEmoji(lookup.query) } : undefined), [lookup?.sign, lookup?.query]);

  useLayoutEffect(() => {
    if (nextCaret.current === undefined) return;
    box.current?.focus();
    box.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = undefined;
  }, [text]);

  const caret = () => box.current?.selectionStart ?? text.length;
  const change = (value: string, at: number) => { setText(value); setLookup(lookupAt(value.slice(0, at))); };
  const insert = (value: string) => {
    const at = caret();
    const start = text.lastIndexOf(lookup!.sign, at - 1);
    nextCaret.current = start + value.length + 1;
    setText(`${text.slice(0, start)}${value} ${text.slice(at)}`);
    setLookup(undefined);
  };
  const open = (sign: Lookup["sign"]) => {
    const before = text.slice(0, caret());
    const added = `${before}${before && !/\s$/.test(before) ? " " : ""}${sign}`;
    nextCaret.current = added.length;
    change(added + text.slice(caret()), added.length);
  };
  const choices = lookup?.sign === "@"
    ? mentions.filter((m) => m.name.toLowerCase().includes(lookup.query.toLowerCase())).slice(0, 6).map((m) => ({ key: m.id, label: <>@{m.name}</>, pick: () => { setPicked([...picked.filter((p) => p.name !== m.name), m]); insert(`@${m.name}`); } }))
    : lookup && emoji.data?.query === lookup.query
      ? emoji.data.found.map(({ name, emoji: part }) => ({ key: name, label: <><EmojiView part={part} /> :{name}:</>, pick: () => insert(part.text) }))
      : [];
  const send = async () => {
    if (busy) return;
    // Clear right away, so typing during a slow send isn't lost. A failed message comes back.
    setText(""); setPicked([]); setLookup(undefined);
    if (await run(() => onSend(serializeMentions(text, picked), also))) { setAlso(false); return; }
    setText((typed) => (typed ? `${text}\n${typed}` : text));
    setPicked((added) => [...picked, ...added]);
  };

  return (
    <form className="grid grid-cols-1 gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <Textarea ref={box} aria-label={label} placeholder={label} rows={2} maxLength={3000} required value={text}
        onChange={(event) => change(event.target.value, event.target.selectionStart)}
        onKeyDown={(event) => {
          const first = lookup?.sign === "@" || lookup?.query ? choices[0] : undefined;
          if (event.key === "Escape") setLookup(undefined);
          if (event.key !== "Enter") return;
          if (first) { event.preventDefault(); first.pick(); } else if ((event.metaKey || event.ctrlKey) && text.trim()) void send();
        }} />
      {choices.length > 0 && <ul aria-label={lookup!.sign === "@" ? "Mention someone" : "Pick an emoji"} className="grid grid-cols-1 rounded-md border p-1">{choices.map((c) => <li key={c.key}><Button variant="ghost" size="sm" className="w-full justify-start" onClick={c.pick}>{c.label}</Button></li>)}</ul>}
      <div className="flex gap-1">
        {mentions.length > 0 && <Button variant="outline" size="sm" aria-label="Mention someone" onClick={() => open("@")}>@</Button>}
        <Button variant="outline" size="sm" aria-label="Add an emoji" onClick={() => open(":")}>☺</Button>
      </div>
      {broadcast && <Checkbox label="Also send to the channel" checked={also} onChange={setAlso} />}
      <Problem>{problem}</Problem>
      <Button type="submit" disabled={busy || !text.trim()}>{button}</Button>
    </form>
  );
}

export const EmojiView = ({ part }: { part: EmojiMatch["emoji"] }) => part.image ? <img src={part.image} alt={part.text} className="inline size-4" /> : <span>{part.text}</span>;
