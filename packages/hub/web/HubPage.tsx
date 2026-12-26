import { Fragment, useState } from "react";
import { type Api, Badge, Button, Checkbox, httpApi, Input, LinkButton, Problem, Section, Select, useAction, useLoad } from "@support-hub/ui";

type Me = { email: string; name: string; admin: boolean; features: string[]; slack: { connected: boolean; connectUrl: string } | null };
type Person = { email: string; name: string; admin: boolean; invited: boolean; delivered: boolean; status: string };
type Item = { id: string; name: string };

export const hubApi = (): Api => httpApi({ "x-support-hub": "1" });

export function HubPage({ api }: { api: Api }) {
  const me = useLoad(() => api.request<Me>("GET", "/app/me"), [api]);
  const { problem, run } = useAction();
  if (me.error?.code === "signed_out") return <Shell><p>Sign in to connect your tools.</p><LinkButton href="/auth/google" className="justify-self-start">Sign in with Google</LinkButton></Shell>;
  if (!me.data) return <Shell><Problem>{me.error?.message}</Problem></Shell>;
  const { name, admin, slack, features } = me.data;
  return (
    <Shell action={<Button variant="ghost" onClick={() => run(async () => { await api.request("POST", "/app/sign-out"); await me.reload(); })}>Sign out</Button>}>
      <Problem>{problem}</Problem>
      <p>Signed in as {name}.</p>
      {slack && <Section title="Slack" action={slack.connected && <Badge variant="success">Connected</Badge>}>
        {slack.connected ? <Button variant="outline" className="justify-self-start" onClick={() => run(async () => { await api.request("POST", "/app/slack/disconnect"); await me.reload(); })}>Disconnect Slack</Button>
          : <><p className="m-0">Connect once, and your messages from tickets post as you.</p><LinkButton className="justify-self-start" href={slack.connectUrl}>Connect Slack</LinkButton></>}
      </Section>}
      {admin && <>
        <Section title="Turned on"><div className="flex flex-wrap gap-2">{features.map((f) => <Badge key={f}>{f}</Badge>)}</div></Section>
        {slack && <Fragment key={String(slack.connected)}>
          <AllowList api={api} path="/app/channels" title="Allowed Slack channels" choose="Channel to allow" empty="None yet. Agents can only post in channels listed here." label={(c) => `#${c.name}`} note={slack.connected ? undefined : "Connect your Slack to add channels."} />
          <AllowList api={api} path="/app/mentions" title="Allowed mentions" choose="Mention to allow" empty="Agents can't mention anyone." label={(m) => (m.id === "people" ? "People, by name" : `@${m.name}`)} note={slack.connected ? undefined : "Connect your Slack to add teams."} />
        </Fragment>}
        <PeopleList api={api} />
        <Errors api={api} />
      </>}
    </Shell>
  );
}

function Shell({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <main className="mx-auto grid grid-cols-1 max-w-3xl gap-4 px-5 py-8"><header className="flex items-center justify-between"><h1 className="m-0 text-2xl font-semibold">Support Hub</h1>{action}</header>{children}</main>;
}

type AllowListProps = { api: Api; path: string; title: string; choose: string; empty: string; label(item: Item): string; note?: string };

function AllowList({ api, path, title, choose, empty, label, note }: AllowListProps) {
  const list = useLoad(() => api.request<{ allowed: Item[]; available: Item[] }>("GET", path), [api, path]);
  const [chosen, setChosen] = useState("");
  const { busy, problem, run } = useAction();
  const allowed = list.data?.allowed ?? [];
  const rest = list.data?.available?.filter((c) => !allowed.some((a) => a.id === c.id)) ?? [];
  const next = rest.find((c) => c.id === chosen) ?? rest[0];
  const change = (method: string, id: string) => run(async () => { await api.request(method, `${path}/${id}`); await list.reload(); });
  return (
    <Section title={title}>
      <Problem>{problem || list.error?.message}</Problem>
      {list.data && !allowed.length && <p className="text-muted-foreground">{empty}</p>}
      <ul className="grid grid-cols-1 gap-1">{allowed.map((c) => <li key={c.id} className="flex items-center justify-between">{label(c)}<Button variant="ghost" size="sm" aria-label={`Remove ${label(c)}`} disabled={busy} onClick={() => change("DELETE", c.id)}>Remove</Button></li>)}</ul>
      {next && <div className="flex gap-2"><Select aria-label={choose} value={next.id} onChange={setChosen} options={rest.map((c) => ({ value: c.id, label: label(c) }))} /><Button aria-label={`Allow ${label(next)}`} disabled={busy} onClick={() => change("PUT", next.id)}>Allow</Button></div>}
      {note && <p className="text-muted-foreground">{note}</p>}
    </Section>
  );
}

function PeopleList({ api }: { api: Api }) {
  const people = useLoad(() => api.request<Person[]>("GET", "/app/people"), [api]);
  const [email, setEmail] = useState("");
  const [asAdmin, setAsAdmin] = useState(false);
  const [message, setMessage] = useState("");
  const { busy, problem, run } = useAction();
  const invite = (to: string, admin: boolean) => run(async () => {
    const result = await api.request<{ delivered: boolean; problem?: string; link: string }>("POST", "/app/invites", { email: to, admin });
    setMessage(result.delivered ? `Sent ${to} a Slack message.` : `${result.problem ?? "Slack isn't connected."} Send ${to} this link: ${result.link}`);
    setEmail("");
    await people.reload();
  });
  const change = (method: string, path: string) => run(async () => { await api.request(method, path); await people.reload(); });
  return (
    <Section title="People">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void invite(email, asAdmin); }}>
        <Input type="email" required aria-label="Email to invite" placeholder="name@company.com" className="w-64" value={email} onChange={(event) => setEmail(event.target.value)} />
        <Checkbox label="Admin" checked={asAdmin} onChange={setAsAdmin} />
        <Button type="submit" disabled={busy}>Invite</Button>
      </form>
      <p role="status" className="text-muted-foreground empty:hidden">{message}</p>
      <Problem>{problem || people.error?.message}</Problem>
      <ul className="m-0 grid grid-cols-1 list-none gap-1 p-0">{people.data?.map((p) => (
        <li key={p.email} className="flex flex-wrap items-center justify-between gap-2 border-b py-1.5 last:border-b-0">
          <span><strong>{p.name}</strong>{p.name !== p.email && <span className="text-muted-foreground"> {p.email}</span>}</span>
          <span className="flex items-center gap-1"><Badge variant={p.status === "Slack connected" ? "success" : "outline"}>{p.status}</Badge>{p.admin && <Badge>Admin</Badge>}
            {p.invited && p.status === "Invited" && <><Button variant="ghost" size="sm" disabled={busy} onClick={() => invite(p.email, false)}>Resend</Button><Button variant="ghost" size="sm" disabled={busy} onClick={() => change("DELETE", `/app/invites/${encodeURIComponent(p.email)}`)}>Revoke</Button></>}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => change(p.admin ? "DELETE" : "PUT", `/app/admins/${encodeURIComponent(p.email)}`)}>{p.admin ? "Remove admin" : "Make admin"}</Button></span>
        </li>))}</ul>
    </Section>
  );
}

function Errors({ api }: { api: Api }) {
  const [search, setSearch] = useState("");
  const errors = useLoad(() => api.request<{ id: number; at: string; event: string; details: string }[]>("GET", `/app/errors?search=${encodeURIComponent(search)}`), [api, search]);
  return (
    <Section title="Errors">
      <Input aria-label="Search errors" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
      <Problem>{errors.error?.message}</Problem>
      {errors.data?.length === 0 && <p className="m-0 text-muted-foreground">No errors in the last 30 days.</p>}
      {errors.data?.map((e) => <details key={e.id}><summary>{new Date(e.at).toLocaleString()} · {e.event}</summary><pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">{JSON.stringify(JSON.parse(e.details), null, 2)}</pre></details>)}
    </Section>
  );
}
