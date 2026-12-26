import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BarChart3, Building2, ChevronDown, Home, LayoutGrid, Lock, Settings, Ticket as TicketIcon, Users } from "lucide-react";
import { Avatar, DemoBar } from "./DemoBar.tsx";

type Comment = { id: number; author: string; public: boolean; text: string; at: string };
type Ticket = { id: number; subject: string; status: string; priority: string | null; category: string | null; tags: string[]; requester: string; assignee: string; comments: Comment[] };

const line = "border-[light-dark(#d8dcde,#39434b)]";
const quiet = "text-[light-dark(#5c6970,#a5b0b7)]";
const panel = "bg-[light-dark(#ffffff,#151a1e)]";

function Demo() {
  const [ticket, setTicket] = useState<Ticket>();
  useEffect(() => {
    const load = () => fetch("/demo/ticket").then((r) => r.json()).then(setTicket, () => {});
    void load();
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => { document.querySelector<HTMLFormElement>("#open")!.submit(); }, []);
  return (
    <div className="flex h-screen flex-col text-sm text-[light-dark(#2f3941,#e6eaec)]">
      <DemoBar />
      <div className="flex min-h-0 flex-1">
        <div aria-hidden="true" className="hidden w-14 shrink-0 flex-col items-center gap-6 bg-[#03363d] py-5 text-[#b7cdd0] md:flex">
          <LayoutGrid className="size-5 text-white" /><Home className="size-5" /><TicketIcon className="size-5 text-white" /><Users className="size-5" /><Building2 className="size-5" /><BarChart3 className="size-5" /><Settings className="mt-auto size-5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div aria-hidden="true" className={`flex h-12 shrink-0 items-end border-b bg-[light-dark(#f8f9f9,#1f262b)] ${line}`}>
            <span className={`flex h-12 max-w-64 items-center gap-2 truncate border-r border-t-2 border-t-[#1f73b7] px-4 ${line} ${panel}`}><TicketIcon className="size-4 shrink-0" /><span className="truncate">{ticket?.subject}</span></span>
            <span className={`flex h-12 items-center px-4 ${quiet}`}>+ Add</span>
          </div>
          {ticket && <div className="flex min-h-0 flex-1">
            <Properties ticket={ticket} />
            <main className={`flex min-w-0 flex-1 flex-col ${panel}`}>
              <header className={`flex items-center gap-3 border-b px-5 py-3 ${line}`}>
                <h1 className="min-w-0 truncate text-lg font-semibold">{ticket.subject}</h1>
                <span className="rounded bg-[#c72a1c] px-1.5 py-0.5 text-xs font-medium text-white capitalize">{ticket.status}</span>
                <span className={`ml-auto shrink-0 ${quiet}`}>Ticket #{ticket.id}</span>
              </header>
              <ol aria-label="Conversation" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">{ticket.comments.map((c) => <CommentView key={c.id} comment={c} />)}</ol>
              <div aria-hidden="true" className={`m-4 mt-0 hidden rounded border lg:block ${line}`}>
                <div className="flex items-center gap-1 px-3 pt-3 font-medium">Public reply <ChevronDown className="size-4" /><span className={`ml-2 font-normal ${quiet}`}>To {ticket.requester}</span></div>
                <div className="h-14" />
              </div>
            </main>
          </div>}
          <div aria-hidden="true" className={`flex h-13 shrink-0 items-center justify-end border-t px-4 ${line} ${panel}`}><span className="flex items-center rounded bg-[light-dark(#2f3941,#d8dcde)] px-4 py-1.5 text-[light-dark(#ffffff,#151a1e)]">Submit as&nbsp;<strong>Open</strong></span></div>
        </div>
        <aside aria-label="Apps" className={`flex w-[380px] shrink-0 flex-col border-l bg-background ${line}`}>
          <h2 className={`flex h-12 shrink-0 items-center gap-2 border-b px-4 font-semibold ${line} ${panel}`}><LayoutGrid aria-hidden="true" className="size-4" />Support Hub</h2>
          <iframe name="sidebar" title="Support Hub sidebar" className="min-h-0 w-full flex-1 border-0" />
        </aside>
      </div>
    </div>
  );
}

function Properties({ ticket }: { ticket: Ticket }) {
  const rows = [["Requester", ticket.requester], ["Assignee", ticket.assignee], ["Category", ticket.category ?? "-"], ["Priority", ticket.priority ?? "-"]] as const;
  return (
    <dl className={`hidden w-56 shrink-0 content-start gap-4 overflow-y-auto border-r bg-[light-dark(#f8f9f9,#1f262b)] p-4 xl:grid ${line}`}>
      {rows.map(([name, value]) => <div key={name} className="grid gap-1"><dt className="font-medium">{name}</dt><dd className={`truncate rounded border px-3 py-2 capitalize ${line} ${panel}`}>{value}</dd></div>)}
      <div className="grid gap-1"><dt className="font-medium">Tags</dt><dd className={`flex min-h-9 flex-wrap gap-1 rounded border p-1.5 ${line} ${panel}`}>{ticket.tags.map((t) => <span key={t} className="rounded bg-[light-dark(#e9ebed,#39434b)] px-2 py-0.5 text-xs">{t}</span>)}</dd></div>
    </dl>
  );
}

function CommentView({ comment }: { comment: Comment }) {
  return (
    <li className="flex gap-3" data-internal={!comment.public || undefined}>
      <Avatar name={comment.author} className={comment.public ? "bg-[#1f73b7]" : "bg-[#5b7a2d]"} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2"><strong>{comment.author}</strong>{!comment.public && <span className="flex items-center gap-1 text-xs text-[light-dark(#8a5300,#f1c27d)]"><Lock aria-hidden="true" className="size-3" />Internal</span>}<time className={`text-xs ${quiet}`} dateTime={comment.at}>{new Date(comment.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time></p>
        <p className={`mt-1 whitespace-pre-wrap break-words ${comment.public ? "" : "rounded border border-[light-dark(#fcdba9,#6b4d1c)] bg-[light-dark(#fff7ed,#33270f)] p-3"}`}>{comment.text}</p>
      </div>
    </li>
  );
}

createRoot(document.getElementById("root")!).render(<Demo />);
