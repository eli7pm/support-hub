// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GmailSidebar, MacroPicker } from "@support-hub/gmail/sidebar";
import { ApiError } from "@support-hub/ui";

afterEach(cleanup);
const conversation = { thread: "t1", subject: "Help", requester: "jordan@customer.example", text: "It broke" };
const ticket = { id: "1042", subject: "Export stops", status: "new", priority: null, type: null, requester: "", assignee: null, tags: ["export"], fields: {}, url: "https://z.example/1042" };
function setup(features = ["zendesk", "hub", "gmail"]) {
  const state = { ticket: null as any, signedIn: true };
  const request = vi.fn(async (method: string, path: string, _body?: any): Promise<any> => {
    if (!state.signedIn) throw new ApiError("Ended", "session_ended");
    if (path === "/api/gmail/session") return { features };
    if (path === "/api/gmail/macros") return [{ id: "7", title: "Ask for a file" }];
    if (path.includes("/macros/")) return { text: "Please send a file" };
    if (path === "/api/gmail/conversation/ticket" || path === "/api/gmail/conversation/link") { state.ticket = ticket; return { ticket }; }
    if (path.startsWith("/api/gmail/conversation?")) return { ticket: state.ticket, matches: [ticket] };
    return { ticket, notes: [] };
  });
  return { state, api: { request } };
}

it("creates a ticket from the email, then shows it", async () => {
  const { api } = setup();
  render(<GmailSidebar api={api} conversation={conversation} onSignIn={async () => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Create ticket" }));
  await screen.findByRole("heading", { name: "#1042 Export stops" });
  expect(api.request).toHaveBeenCalledWith("POST", "/api/gmail/conversation/ticket", conversation);
  expect(screen.queryByText("Triage")).toBeNull();
  fireEvent.change(screen.getByLabelText(/priority/i), { target: { value: "high" } });
  await waitFor(() => expect(api.request).toHaveBeenCalledWith("PATCH", "/api/gmail/tickets/1042", { priority: "high" }));
});
it("asks to sign in, then loads", async () => {
  const { api, state } = setup();
  state.signedIn = false;
  render(<GmailSidebar api={api} conversation={conversation} onSignIn={async () => { state.signedIn = true; }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Sign in with Support Hub" }));
  await screen.findByRole("button", { name: "Create ticket" });
});
it("inserts a macro into the reply", async () => {
  const { api, state } = setup();
  state.ticket = ticket;
  const onInsert = vi.fn();
  render(<MacroPicker api={api} thread="t1" onInsert={onInsert} />);
  fireEvent.click(await screen.findByRole("button", { name: "Ask for a file" }));
  await waitFor(() => expect(onInsert).toHaveBeenCalledWith("Please send a file"));
});
it("shows Slack thread notes as one line until you open them", async () => {
  const note = (id: string, text: string) => ({ id, author: "Sam", fromAgent: true, public: false, text, createdAt: "" });
  const notes = [note("1", "Slack thread started in #eng:\n\nSeen this?\n\nhttps://x.example/p1"), note("2", "Called them")];
  const request = async (_method: string, path: string): Promise<any> => {
    if (path === "/api/gmail/session") return { features: [] };
    if (path.startsWith("/api/gmail/conversation")) return { ticket, matches: [] };
    return path === "/api/gmail/agents" ? [] : { ticket, notes };
  };
  render(<GmailSidebar api={{ request }} conversation={conversation} onSignIn={async () => {}} />);
  await screen.findByText("Slack thread started in #eng");
  expect(screen.getByText("Called them")).toBeTruthy();
  expect(screen.queryByText(/Seen this\?/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(screen.getByText(/Seen this\?/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(screen.queryByText(/Seen this\?/)).toBeNull();
});
