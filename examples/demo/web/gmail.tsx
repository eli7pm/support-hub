import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Archive, ArrowLeft, Clock, File, Inbox, Mail, Menu, PanelRight, Pencil, Reply, Search, Send, Star, Trash2, Zap } from "lucide-react";
import { GmailSidebar, MacroPicker } from "@support-hub/gmail/sidebar";
import { mount } from "@support-hub/gmail/mount";
import { httpApi } from "@support-hub/ui";
import { Avatar, DemoBar } from "./DemoBar.tsx";

const { token } = await fetch("/demo/gmail/token").then((r) => r.json());
const api = httpApi({ authorization: `Bearer ${token}` });
const conversation = { thread: "demo-thread", subject: "Invoice shows the wrong address", requester: "jordan@customer.example", text: "Hi, our last invoice still has our old address. Can you fix it?" };
const folders = [["Inbox", Inbox], ["Starred", Star], ["Snoozed", Clock], ["Sent", Send], ["Drafts", File]] as const;

const sheet = "bg-[light-dark(#ffffff,#131314)]";
const quiet = "text-[light-dark(#5f6368,#a8abaf)]";

function Demo() {
  const [reply, setReply] = useState("");
  const [picking, setPicking] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { host, unmount } = mount(<GmailSidebar api={api} conversation={conversation} onSignIn={async () => location.reload()} />, "/demo/assets/demo.css");
    panel.current!.append(host);
    return () => { unmount(); host.remove(); };
  }, []);
  return (
    <div className="flex h-screen flex-col bg-[light-dark(#f6f8fc,#1b1b1b)] font-[Roboto,Arial,sans-serif] text-sm text-[light-dark(#202124,#e3e3e3)]">
      <DemoBar />
      <div aria-hidden="true" className="flex h-16 shrink-0 items-center gap-4 px-5">
        <Menu className="size-5" /><span className="hidden w-36 items-center gap-2 text-xl md:flex"><Mail className="size-6" />Mail</span>
        <span className={`flex h-12 max-w-2xl flex-1 items-center gap-3 rounded-full bg-[light-dark(#e9eef6,#2d2f31)] px-4 text-base ${quiet}`}><Search className="size-5" />Search mail</span>
        <Avatar name="Sam Rivera" className="ml-auto bg-[#7b4bb7]" />
      </div>
      <div className="flex min-h-0 flex-1 gap-3 pr-3 pb-3">
        <div aria-hidden="true" className="hidden w-52 shrink-0 flex-col pr-1 lg:flex">
          <span className="mb-4 ml-2 flex h-14 w-fit items-center gap-3 rounded-2xl bg-[light-dark(#c2e7ff,#004a77)] px-5 font-medium"><Pencil className="size-5" />Compose</span>
          {folders.map(([name, Icon], index) => <span key={name} className={`flex h-8 items-center gap-4 rounded-r-full pl-6 ${index === 0 ? "bg-[light-dark(#d3e3fd,#0842a0)] font-semibold" : ""}`}><Icon className="size-4" />{name}</span>)}
        </div>
        <main className={`flex min-w-0 flex-1 flex-col overflow-y-auto rounded-2xl ${sheet}`}>
          <div aria-hidden="true" className={`flex h-12 shrink-0 items-center gap-6 px-5 ${quiet}`}><ArrowLeft className="size-5" /><Archive className="size-5" /><Trash2 className="size-5" /><Mail className="size-5" /></div>
          <div className="px-5 pb-6 md:pl-[4.5rem]"><h1 className="text-[1.375rem]">{conversation.subject} <span className="ml-1 rounded bg-[light-dark(#dddddd,#444746)] px-1.5 py-0.5 align-middle text-xs">Inbox</span></h1></div>
          <article className="flex gap-4 px-5">
            <Avatar name="Jordan Lee" className="bg-[#0b8043]" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2"><strong>Jordan Lee</strong><span className={`text-xs ${quiet}`}>&lt;{conversation.requester}&gt;</span></p>
              <p className={`text-xs ${quiet}`}>to support</p>
              <p className="py-6">{conversation.text}</p>
              <div className="rounded-2xl p-4 shadow-[0_1px_3px_1px_light-dark(rgb(60_64_67/0.2),rgb(0_0_0/0.6))]">
                <p className={`flex items-center gap-2 ${quiet}`}><Reply aria-hidden="true" className="size-4" />{conversation.requester}</p>
                <textarea aria-label="Reply" rows={5} className="mt-3 block w-full resize-none outline-none" value={reply} onChange={(event) => setReply(event.target.value)} />
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="rounded-full bg-[light-dark(#0b57d0,#a8c7fa)] px-6 py-2 font-medium text-[light-dark(#ffffff,#062e6f)]">Send</span>
                  <button type="button" aria-expanded={picking} className="flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 hover:bg-[light-dark(#f1f3f4,#2d2f31)]" onClick={() => setPicking(!picking)}><Zap aria-hidden="true" className="size-4" />Macros</button>
                </div>
                {picking && <div className="mt-2 w-fit rounded-md border bg-card shadow-md"><MacroPicker api={api} thread={conversation.thread} onInsert={(text) => { setReply(reply + text); setPicking(false); }} /></div>}
              </div>
            </div>
          </article>
        </main>
        <aside aria-label="Support Hub" className={`flex w-[360px] shrink-0 flex-col overflow-hidden rounded-2xl ${sheet}`}>
          <p className="flex h-12 shrink-0 items-center gap-2 px-4 text-base"><PanelRight aria-hidden="true" className="size-4" />Support Hub</p>
          <div ref={panel} className="min-h-0 flex-1 overflow-y-auto" />
        </aside>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Demo />);
