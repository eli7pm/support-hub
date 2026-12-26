// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TriagePanel } from "@support-hub/triage/panel";

afterEach(cleanup);
it("asks only when clicked, then applies everything that's waiting", async () => {
  let suggestions: any = null;
  const request = vi.fn(async (method: string, path: string, body?: any): Promise<any> => {
    if (path.endsWith("/apply")) suggestions.forEach((s: any) => { s.applied = body.keys.includes(s.key); });
    else if (method === "POST") suggestions = [{ key: "a", label: "Category", value: "bug", valueLabel: "Bug", reason: "It fails." }, { key: "b", label: "Priority", value: "high", valueLabel: "High", reason: "" }, { key: "c", label: "Type", value: null, valueLabel: null, reason: "Unclear." }];
    return { suggestions: structuredClone(suggestions) };
  });
  const onApplied = vi.fn();
  render(<TriagePanel api={{ request }} ticketId="5" onApplied={onApplied} />);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(request.mock.calls[0]![0]).toBe("GET");
  fireEvent.click(screen.getByRole("button", { name: "Suggest fields" }));
  await screen.findByText("Not sure");
  fireEvent.click(screen.getByRole("button", { name: "Apply all" }));
  await waitFor(() => expect(screen.getAllByText("Applied")).toHaveLength(2));
  expect(request).toHaveBeenCalledWith("POST", "/api/triage/tickets/5/apply", { keys: ["a", "b"] });
  expect(onApplied).toHaveBeenCalled();
});
