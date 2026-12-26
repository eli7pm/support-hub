import { useEffect, useState } from "react";
import { type Api, Badge, Button, Collapsible, Input, LinkButton, Problem, Section, Select, useAction, useLoad } from "@support-hub/ui";
import type { Part } from "../src/text.ts";
import { Composer, type EmojiMatch, EmojiView, type Mention } from "./Composer.tsx";

const emojiFinder = (api: Api) => (query: string) => api.request<EmojiMatch[]>("GET", `/api/slack/emoji?q=${encodeURIComponent(query)}`);
type Message = { ts: string; author: string; avatar?: string; mine: boolean; unread: boolean; parts: Part[]; reactions: { emoji: EmojiMatch["emoji"]; count: number; people: string[] }[] };
type Thread = { id: number; channelName: string; url: string; messages: Message[]; unread: number; problem?: string };

export function Threads({ api, ticketId }: { api: Api; ticketId: string }) {
  const status = useLoad(() => api.request<{ connected: boolean; connectUrl?: string }>("GET", "/api/slack/status"), [api]);
  const [waiting, setWaiting] = useState(false);
  const connected = status.data?.connected;
  useEffect(() => {
    if (connected) { setWaiting(false); return; }
    const check = () => { if (!document.hidden) void status.reload(); };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    const timer = waiting ? setInterval(() => void status.reload(), 2000) : undefined;
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); clearInterval(timer); };
  }, [connected, waiting, status.reload]);
  if (connected) return <Connected api={api} ticketId={ticketId} onDisconnected={status.reload} />;
  return (
    <Section title="Slack">
      <Problem>{status.error?.message}</Problem>
      {status.data && <>
        <p className="m-0">Connect Slack once to ask your team from the ticket. Messages post as you.</p>
        <LinkButton href={status.data.connectUrl} target="_blank" rel="noreferrer" onClick={() => setWaiting(true)}>Connect Slack</LinkButton>
        <p role="status" className="text-muted-foreground empty:hidden">{waiting && "Waiting for Slack. This updates by itself."}</p>
      </>}
    </Section>
  );
}

function Connected({ api, ticketId, onDisconnected }: { api: Api; ticketId: string; onDisconnected(): void }) {
  const base = `/api/slack/tickets/${ticketId}`;
  const options = useLoad(() => api.request<{ channels: { id: string; name: string }[]; mentions: Mention[] }>("GET", "/api/slack/options"), [api]);
  const threads = useLoad(() => api.request<Thread[]>("GET", `${base}/threads`), [api, base]);
  const [channel, setChannel] = useState("");
  const [link, setLink] = useState("");
  const [warning, setWarning] = useState("");
  const linking = useAction();
  const mentions = options.data?.mentions ?? [];
  const channels = options.data?.channels ?? [];

  useEffect(() => {
    const stop = new AbortController();
    let streaming = false;
    let checkedAt = Date.now();
    const refresh = () => { checkedAt = Date.now(); void threads.reload(); };
    const listen = async () => {
      while (api.live && !stop.signal.aborted) {
        streaming = true;
        await api.live(`${base}/live`, refresh, stop.signal).catch(() => {});
        streaming = false;
        if (!stop.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    };
    void listen();
    const timer = setInterval(() => { if (!document.hidden && Date.now() - checkedAt >= (streaming ? 60_000 : 10_000)) refresh(); }, 2000);
    return () => { stop.abort(); clearInterval(timer); };
  }, [api, base, threads.reload]);
  const needsReconnect = threads.error?.code === "slack_reconnect";
  useEffect(() => { if (needsReconnect) onDisconnected(); }, [needsReconnect]);

  const saved = (result: { noted: boolean }) => {
    setWarning(result.noted ? "" : "Done in Slack, but the ticket note couldn't be added.");
    return threads.reload();
  };
  return (
    <>
      <Section title="Ask in Slack">
        <Problem>{options.error?.message}</Problem>
        {options.data && !channels.length ? <p className="m-0 text-muted-foreground">No channels are available yet. Ask an admin to allow one you've joined.</p> : <>
          <Select aria-label="Channel" value={channel || channels[0]?.id || ""} onChange={setChannel} options={channels.map((c) => ({ value: c.id, label: `#${c.name}` }))} />
          <Composer label="Your question" button="Start thread" mentions={mentions} findEmoji={emojiFinder(api)} onSend={async (text) => saved(await api.request("POST", `${base}/threads`, { channelId: channel || channels[0]?.id, text }))} />
        </>}
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void linking.run(async () => { await saved(await api.request("POST", `${base}/links`, { url: link })); setLink(""); }); }}>
          <Input aria-label="Slack message link" placeholder="Or paste a Slack link" value={link} onChange={(event) => setLink(event.target.value)} />
          <Button type="submit" variant="outline" disabled={linking.busy || !link.trim()}>Link</Button>
        </form>
        <Problem>{linking.problem || warning}</Problem>
      </Section>
      <Problem>{needsReconnect ? "" : threads.error?.message}</Problem>
      {threads.data?.map((thread, index) => <ThreadView key={thread.id} api={api} base={base} thread={thread} mentions={mentions} startOpen={index === 0} onChange={threads.reload} onUnlinked={saved} />)}
    </>
  );
}

function ThreadView({ api, base, thread, mentions, startOpen, onChange, onUnlinked }: { api: Api; base: string; thread: Thread; mentions: Mention[]; startOpen: boolean; onChange(): Promise<void>; onUnlinked(result: { noted: boolean }): Promise<void> }) {
  const [open, setOpen] = useState(startOpen);
  const unlink = useAction();
  const path = `${base}/threads/${thread.id}`;
  const last = thread.messages.at(-1)?.ts;
  const read = () => { if (thread.unread && last) void api.request("POST", `${path}/read`, { ts: last }).then(onChange); };
  return (
    <article aria-label={`Thread in #${thread.channelName}`}>
      <Collapsible title={`#${thread.channelName}`} badge={thread.unread > 0 && <Badge variant="default">{thread.unread} new</Badge>} open={open} onOpenChange={setOpen}>
        <Problem>{thread.problem}</Problem>
        <ol className="m-0 grid grid-cols-1 list-none gap-2 p-0">{thread.messages.map((m) => (
          <li key={m.ts} className={`rounded-md p-2.5 ${m.unread ? "bg-secondary ring-2 ring-primary" : "bg-muted"}`}>
            <strong>{m.author}</strong>
            <SlackText parts={m.parts} />
            {m.reactions.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{m.reactions.map((r) => <Badge key={r.emoji.text} variant="outline" title={r.people.join(", ")}><EmojiView part={r.emoji} /> {r.count}</Badge>)}</div>}
          </li>))}
        </ol>
        {thread.unread > 0 && <Button variant="outline" onClick={read}>Mark as read</Button>}
        {!thread.problem && <Composer label={`Reply in #${thread.channelName}`} button="Reply" broadcast mentions={mentions} findEmoji={emojiFinder(api)} onSend={async (text, broadcast) => { await api.request("POST", `${path}/replies`, { text, broadcast }); await onChange(); }} />}
        <div className="flex gap-2">
          <LinkButton variant="ghost" size="sm" href={thread.url} target="_blank" rel="noreferrer">Open in Slack</LinkButton>
          <Button variant="ghost" size="sm" disabled={unlink.busy} onClick={() => unlink.run(async () => onUnlinked(await api.request("DELETE", path)))}>Unlink</Button>
        </div>
        <Problem>{unlink.problem}</Problem>
      </Collapsible>
    </article>
  );
}


export function SlackText({ parts }: { parts: Part[] }) {
  return (
    <p className="m-0 whitespace-pre-wrap wrap-anywhere">{parts.map((part, index) => {
      if (part.type === "emoji") return <EmojiView key={index} part={part} />;
      if (part.type === "code") return <code key={index} className="rounded bg-background px-1">{part.text}</code>;
      if (part.type === "mention") return <span key={index} className="font-medium text-primary">{part.text}</span>;
      if (part.type === "link") return <a key={index} href={part.url} target="_blank" rel="noreferrer" className="text-primary underline">{part.text}</a>;
      return part.text;
    })}</p>
  );
}
