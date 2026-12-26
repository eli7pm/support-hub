import { useEffect, useState } from "react";
import { Threads } from "@support-hub/slack/threads";
import { TriagePanel } from "@support-hub/triage/panel";
import { httpApi, Problem } from "@support-hub/ui";

const { session, features = "" } = document.documentElement.dataset;
const enabled = features.split(",");
const api = httpApi({ authorization: `Bearer ${session}` });

async function currentTicket(): Promise<string> {
  const own = new URLSearchParams(location.search).get("ticket");
  if (own) return own;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://static.zdassets.com/zendesk_app_framework_sdk/2.0/zaf_sdk.min.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Zendesk didn't load. Reload the ticket."));
    document.head.append(script);
  });
  const client = (window as any).ZAFClient.init();
  if (!client) throw new Error("Open this from a Zendesk ticket.");
  client.invoke("resize", { width: "100%", height: "620px" });
  return String((await client.get("ticket.id"))["ticket.id"]);
}

export function Sidebar() {
  const [ticketId, setTicketId] = useState<string>();
  const [problem, setProblem] = useState("");
  useEffect(() => { currentTicket().then(setTicketId, (error) => setProblem(error.message)); }, []);
  if (!ticketId) return <main className="p-3"><Problem>{problem}</Problem></main>;
  return (
    <main className="flex flex-col gap-3 p-3">
      {enabled.includes("triage") && <TriagePanel api={api} ticketId={ticketId} />}
      {enabled.includes("slack") && <Threads api={api} ticketId={ticketId} />}
      {!enabled.includes("triage") && !enabled.includes("slack") && <p>No ticket tools are turned on.</p>}
    </main>
  );
}
