import { type Api, Badge, Button, Problem, Section, useAction, useLoad } from "@support-hub/ui";
import type { Suggestion } from "../src/index.ts";

export function TriagePanel({ api, ticketId, onApplied }: { api: Api; ticketId: string; onApplied?(): void }) {
  const path = `/api/triage/tickets/${ticketId}`;
  const saved = useLoad(() => api.request<{ suggestions: Suggestion[] | null }>("GET", path), [api, path]);
  const { busy, problem, run } = useAction();
  const suggestions = saved.data?.suggestions;
  const waiting = suggestions?.filter((s) => s.value !== null && !s.applied) ?? [];
  const apply = (keys: string[]) => run(async () => { await api.request("POST", `${path}/apply`, { keys }); await saved.reload(); onApplied?.(); });
  return (
    <Section title="Triage" action={<Button variant="outline" size="sm" disabled={busy} onClick={() => run(async () => { await api.request("POST", path); await saved.reload(); })}>{busy ? "Working…" : suggestions ? "Suggest again" : "Suggest fields"}</Button>}>
      <Problem>{problem || saved.error?.message}</Problem>
      {!suggestions && <p className="m-0 text-muted-foreground">Claude reads the latest messages and suggests fields. Nothing changes until you apply it.</p>}
      {suggestions && <ul className="m-0 grid grid-cols-1 list-none gap-2 p-0">{suggestions.map((s) => (
        <li key={s.key} className="grid grid-cols-1 gap-1 rounded-md bg-muted p-2.5">
          <div className="flex items-center justify-between gap-2"><span>{s.label}: <strong>{s.valueLabel ?? "Not sure"}</strong></span>
            {s.applied ? <Badge variant="success">Applied</Badge> : s.value !== null && <Button variant="ghost" size="sm" aria-label={`Apply ${s.label}`} disabled={busy} onClick={() => apply([s.key])}>Apply</Button>}</div>
          <span className="text-muted-foreground">{s.reason}</span>
        </li>))}</ul>}
      {waiting.length > 1 && <Button disabled={busy} onClick={() => apply(waiting.map((s) => s.key))}>Apply all</Button>}
    </Section>
  );
}
