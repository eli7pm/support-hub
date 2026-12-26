import { useState } from "react";
import { type Comment, type Macro, mentionPattern, type Ticket } from "@support-hub/core/shared";
import { Composer, type Mention } from "@support-hub/slack/composer";
import { isThreadNote } from "@support-hub/slack/notes";
import { Threads } from "@support-hub/slack/threads";
import { TriagePanel } from "@support-hub/triage/panel";
import { type Api, Badge, Button, Collapsible, Input, Problem, Section, Select, useAction, useLoad } from "@support-hub/ui";

export type Conversation = { thread: string; subject: string; requester: string; text: string };

export function GmailSidebar({ api, conversation, onSignIn }: { api: Api; conversation: Conversation; onSignIn(): Promise<unknown> }) {
  const query = new URLSearchParams({ thread: conversation.thread, requester: conversation.requester });
  const session = useLoad(() => api.request<{ features: string[] }>("GET", "/api/gmail/session"), [api]);
  const found = useLoad(() => api.request<{ ticket: Ticket | null; matches: Ticket[] }>("GET", `/api/gmail/conversation?${query}`), [api, conversation.thread]);
  const { busy, problem, run } = useAction();
  if (session.error?.code === "session_ended") {
    return <main className="grid grid-cols-1 gap-2 p-3"><p className="m-0">Sign in to see this email's ticket.</p><Button disabled={busy} onClick={() => run(async () => { await onSignIn(); await Promise.all([session.reload(), found.reload()]); })}>Sign in with Support Hub</Button><Problem>{problem}</Problem></main>;
  }
  if (!session.data || !found.data) return <main className="p-3"><Problem>{session.error?.message ?? found.error?.message}</Problem></main>;
  const { ticket, matches } = found.data;
  if (ticket) return <main className="flex flex-col gap-3 p-3"><TicketView api={api} id={ticket.id} features={session.data.features} /></main>;
  const link = (ticketId: string) => run(async () => { await api.request("POST", "/api/gmail/conversation/link", { thread: conversation.thread, ticketId }); await found.reload(); });
  return (
    <main className="flex flex-col gap-3 p-3">
      <Section title="No ticket yet">
        <Button disabled={busy} onClick={() => run(async () => { await api.request("POST", "/api/gmail/conversation/ticket", conversation); await found.reload(); })}>Create ticket</Button>
        <LinkForm busy={busy} onLink={link} />
        <Problem>{problem}</Problem>
      </Section>
      {matches.length > 0 && <Section title={`More from ${conversation.requester}`}><ul className="m-0 grid grid-cols-1 list-none gap-1 p-0">{matches.map((t) => <li key={t.id} className="flex items-center justify-between gap-2"><span>#{t.id} {t.subject}</span><Button variant="ghost" aria-label={`Use ticket ${t.id}`} disabled={busy} onClick={() => link(t.id)}>Use</Button></li>)}</ul></Section>}
    </main>
  );
}

function LinkForm({ busy, onLink }: { busy: boolean; onLink(id: string): void }) {
  const [id, setId] = useState("");
  return <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); onLink(id.replace("#", "").trim()); }}><Input aria-label="Ticket number" placeholder="Or a ticket number" value={id} onChange={(event) => setId(event.target.value)} /><Button type="submit" variant="outline" disabled={busy || !id.trim()}>Link</Button></form>;
}

function TicketView({ api, id, features }: { api: Api; id: string; features: string[] }) {
  const path = `/api/gmail/tickets/${id}`;
  const details = useLoad(() => api.request<{ ticket: Ticket; notes: Comment[] }>("GET", path), [api, path]);
  const agents = useLoad(async () => (await api.request<{ id: string; name: string }[]>("GET", "/api/gmail/agents")).map((a): Mention => ({ ...a, kind: "person" })), [api]);
  const [tag, setTag] = useState("");
  const [showNotes, setShowNotes] = useState(true);
  const { busy, problem, run } = useAction();
  if (!details.data) return <Problem>{details.error?.message}</Problem>;
  const { ticket, notes } = details.data;
  const change = (changes: object) => run(async () => { await api.request("PATCH", path, changes); await details.reload(); });
  const pick = (name: "status" | "priority", options: string[]) => {
    const value = ticket[name] ?? "";
    const extra = value && !options.includes(value) ? [{ value, label: value, disabled: true }] : [];
    return <div className="grid grid-cols-1 gap-1 text-muted-foreground"><span className="capitalize">{name}</span><Select aria-label={name} value={value} placeholder="Not set" disabled={busy || ticket.status === "closed"} onChange={(next) => change({ [name]: next })} options={[...extra, ...options.map((o) => ({ value: o, label: o }))]} /></div>;
  };
  return (
    <>
      <Section title={`#${ticket.id} ${ticket.subject}`} action={<a className="text-sm underline underline-offset-4" href={ticket.url} target="_blank" rel="noreferrer">Open</a>}>
        <span className="text-muted-foreground">{ticket.assignee ? `Assigned to ${ticket.assignee}` : "Not assigned"}</span>
        <div className="grid grid-cols-2 gap-2">{pick("status", ["open", "pending", "hold", "solved"])}{pick("priority", ["low", "normal", "high", "urgent"])}</div>
        <div className="flex flex-wrap gap-1">{ticket.tags.map((t) => <Badge key={t} title={t}><span className="truncate">{t}</span> <button type="button" aria-label={`Remove tag ${t}`} className="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground" disabled={busy} onClick={() => change({ tags: ticket.tags.filter((x) => x !== t) })}>×</button></Badge>)}</div>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void change({ tags: [...new Set([...ticket.tags, tag.trim()])] }).then((ok) => { if (ok) setTag(""); }); }}><Input aria-label="Add a tag" placeholder="Add a tag" value={tag} onChange={(event) => setTag(event.target.value)} /><Button type="submit" variant="outline" disabled={busy || !tag.trim()}>Add</Button></form>
        <Problem>{problem || details.error?.message}</Problem>
      </Section>
      {features.includes("triage") && <TriagePanel api={api} ticketId={id} onApplied={details.reload} />}
      <Collapsible title="Internal notes" badge={notes.length > 0 && <Badge>{notes.length}</Badge>} open={showNotes} onOpenChange={setShowNotes}>
        <Composer label="New internal note" button="Add note" mentions={agents.data ?? []} findEmoji={(query) => api.request("GET", `/api/gmail/emoji?q=${encodeURIComponent(query)}`)} onSend={async (text) => { await api.request("POST", `${path}/notes`, { text }); await details.reload(); }} />
        <ul className="m-0 grid grid-cols-1 list-none gap-2 p-0">{notes.map((n) => <li key={n.id} className="rounded-md bg-muted p-2.5"><strong>{n.author}</strong><NoteText text={n.text} names={(agents.data ?? []).map((a) => a.name)} /></li>)}</ul>
      </Collapsible>
      {features.includes("slack") && <Threads api={api} ticketId={id} />}
    </>
  );
}

function NoteText({ text, names }: { text: string; names: string[] }) {
  const fromThread = isThreadNote(text);
  const long = fromThread || text.length > 300 || text.split("\n").length > 6;
  const [open, setOpen] = useState(false);
  const shown = fromThread && !open ? text.split("\n")[0]!.replace(/:$/, "") : text;
  const parts = names.length ? shown.split(mentionPattern(names)) : [shown];
  return (
    <>
      <p className={`whitespace-pre-wrap wrap-anywhere ${long && !open ? "line-clamp-4" : ""}`}>{parts.map((part, index) => (index % 2 ? <span key={index} className="font-medium text-primary">{part}</span> : part))}</p>
      {long && <Button variant="ghost" size="sm" className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</Button>}
    </>
  );
}

export function MacroPicker({ api, thread, onInsert }: { api: Api; thread: string; onInsert(text: string): void }) {
  const data = useLoad(async () => {
    const [macros, { ticket }] = await Promise.all([api.request<Macro[]>("GET", "/api/gmail/macros"), api.request<{ ticket: Ticket | null }>("GET", `/api/gmail/conversation?${new URLSearchParams({ thread })}`)]);
    return { macros, ticket };
  }, [api, thread]);
  const { busy, problem, run } = useAction();
  if (!data.data) return <Problem>{data.error?.message}</Problem>;
  const { macros, ticket } = data.data;
  if (!ticket) return <p className="m-0 p-3">Link this email to a ticket first.</p>;
  return <div className="grid grid-cols-1 p-2">{macros.map((m) => <Button key={m.id} variant="ghost" className="justify-start" disabled={busy} onClick={() => run(async () => onInsert((await api.request<{ text: string }>("GET", `/api/gmail/tickets/${ticket.id}/macros/${m.id}`)).text))}>{m.title}</Button>)}<Problem>{problem}</Problem></div>;
}
