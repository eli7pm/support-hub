// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Threads } from "@support-hub/slack/threads";
import { ApiError } from "@support-hub/ui";
import { serializeMentions } from "../web/Composer.tsx";

afterEach(cleanup);
const message = { ts: "1.1", author: "Priya", mine: false, unread: true, parts: [{ type: "text", text: "On it" }], reactions: [] };
const answers: Record<string, any> = {
  "GET /api/slack/status": { connected: true },
  "GET /api/slack/options": { channels: [{ id: "C1", name: "eng" }], mentions: [{ id: "U2", name: "Priya Shah", kind: "person" }] },
  "GET /api/slack/tickets/5/threads": [{ id: 3, channelName: "eng", url: "https://x.example", messages: [message], unread: 1 }],
};
const fakeApi = (extra: Record<string, any> = {}) => {
  const all = { ...answers, ...extra };
  return { request: vi.fn(async (method: string, path: string, _body?: unknown): Promise<any> => { const answer = all[`${method} ${path}`] ?? { noted: true }; if (answer instanceof Error) throw answer; return answer; }) };
};

it("turns picked names into mentions, longest first", () => {
  const picked = [{ id: "U1", name: "Sam", kind: "person" as const }, { id: "U2", name: "Sam Lee", kind: "person" as const }];
  expect(serializeMentions("Hi @Sam Lee and @Sam, not me@Sam or @Samuel", picked)).toBe("Hi @[Sam Lee](U2) and @[Sam](U1), not me@Sam or @Samuel");
});
it("starts a thread with a mention picked from the list", async () => {
  const api = fakeApi();
  render(<Threads api={api} ticketId="5" />);
  const box = await screen.findByLabelText("Your question");
  await screen.findByRole("option", { name: "#eng" });
  fireEvent.change(box, { target: { value: "@pri", selectionStart: 4 } });
  fireEvent.click(screen.getByRole("button", { name: "@Priya Shah" }));
  fireEvent.click(screen.getByRole("button", { name: "Start thread" }));
  await waitFor(() => expect(api.request).toHaveBeenCalledWith("POST", "/api/slack/tickets/5/threads", { channelId: "C1", text: "@[Priya Shah](U2) " }));
});
it("shows unread replies, marks them read and keeps the message if sending fails", async () => {
  const api = fakeApi({ "POST /api/slack/tickets/5/threads/3/replies": new ApiError("Slack is busy.") });
  render(<Threads api={api} ticketId="5" />);
  await screen.findByText("1 new");
  fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));
  expect(api.request).toHaveBeenCalledWith("POST", "/api/slack/tickets/5/threads/3/read", { ts: "1.1" });
  const reply = screen.getByLabelText<HTMLTextAreaElement>("Reply in #eng");
  fireEvent.change(reply, { target: { value: "Thanks" } });
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  await screen.findByText("Slack is busy.");
  expect(reply.value).toBe("Thanks");
});
it("offers to connect Slack first", async () => {
  render(<Threads api={fakeApi({ "GET /api/slack/status": { connected: false, connectUrl: "https://hub.example/go" } })} ticketId="5" />);
  expect((await screen.findByRole("link", { name: "Connect Slack" })).getAttribute("href")).toBe("https://hub.example/go");
});
it("updates by itself once Slack is connected, without asking before you click", async () => {
  const status = { connected: false, connectUrl: "https://hub.example/go" };
  const api = fakeApi({ "GET /api/slack/status": status });
  const checks = () => api.request.mock.calls.filter(([, path]) => path === "/api/slack/status").length;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<Threads api={api} ticketId="5" />);
    const link = await screen.findByRole("link", { name: "Connect Slack" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checks()).toBe(1);
    fireEvent.click(link);
    expect(screen.getByRole("status").textContent).toContain("Waiting for Slack");
    api.request.mockImplementation(async (method, path) => path === "/api/slack/status" ? { connected: true } : answers[`${method} ${path}`]);
    await vi.advanceTimersByTimeAsync(2100);
    expect(await screen.findByLabelText("Your question")).toBeTruthy();
    const after = checks();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(checks()).toBe(after);
  } finally { vi.useRealTimers(); }
});
it("checks again when you come back to the tab", async () => {
  const api = fakeApi({ "GET /api/slack/status": { connected: false, connectUrl: "https://hub.example/go" } });
  render(<Threads api={api} ticketId="5" />);
  await screen.findByRole("link", { name: "Connect Slack" });
  api.request.mockImplementation(async (method, path) => path === "/api/slack/status" ? { connected: true } : answers[`${method} ${path}`]);
  fireEvent.focus(window);
  expect(await screen.findByLabelText("Your question")).toBeTruthy();
});
it("adds an emoji where the cursor is, from the button or by typing its name", async () => {
  const api = fakeApi({ "GET /api/slack/emoji?q=": [{ name: "eyes", emoji: { type: "emoji", text: "👀" } }], "GET /api/slack/emoji?q=shi": [{ name: "shipit", emoji: { type: "emoji", text: ":shipit:", image: "https://e.example/s.png" } }] });
  render(<Threads api={api} ticketId="5" />);
  const box = await screen.findByLabelText<HTMLTextAreaElement>("Your question");
  fireEvent.change(box, { target: { value: "On it, thanks", selectionStart: 5 } });
  box.setSelectionRange(5, 5);
  fireEvent.click(screen.getAllByRole("button", { name: "Add an emoji" })[0]!);
  fireEvent.click(await screen.findByRole("button", { name: /:eyes:/ }));
  expect(box.value).toBe("On it 👀 , thanks");
  expect(box.selectionStart).toBe(9);
  fireEvent.change(box, { target: { value: "@Priya :shi", selectionStart: 11 } });
  await screen.findByRole("button", { name: /:shipit:/ });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(box.value).toBe("@Priya :shipit: ");
});
it("opens the newest thread, keeps the rest collapsed and still shows what's new", async () => {
  const thread = (id: number, channelName: string, text: string) => ({ id, channelName, url: "https://x.example", unread: 1, messages: [{ ...message, parts: [{ type: "text", text }] }] });
  render(<Threads api={fakeApi({ "GET /api/slack/tickets/5/threads": [thread(2, "eng", "Newest"), thread(1, "billing", "Older")] })} ticketId="5" />);
  await screen.findByText("Newest");
  const hidden = (text: string) => screen.getByText(text).closest("[hidden]") !== null;
  expect([hidden("Newest"), hidden("Older")]).toEqual([false, true]);
  expect(screen.getAllByText("1 new")).toHaveLength(2);
  const older = screen.getByRole("button", { name: "#billing" });
  expect(older.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(older);
  expect(hidden("Older")).toBe(false);
  const draft = screen.getByLabelText<HTMLTextAreaElement>("Reply in #eng");
  fireEvent.change(draft, { target: { value: "Half-written" } });
  fireEvent.click(screen.getByRole("button", { name: "#eng" }));
  expect(hidden("Newest")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "#eng" }));
  expect(screen.getByLabelText<HTMLTextAreaElement>("Reply in #eng").value).toBe("Half-written");
});
it("keeps what you type while a message is still sending", async () => {
  let finish = (_result: unknown) => {};
  const api = fakeApi({ "POST /api/slack/tickets/5/threads/3/replies": new Promise((resolve) => { finish = resolve; }) });
  render(<Threads api={api} ticketId="5" />);
  const reply = await screen.findByLabelText<HTMLTextAreaElement>("Reply in #eng");
  fireEvent.change(reply, { target: { value: "First" } });
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  expect(reply.value).toBe("");
  fireEvent.change(reply, { target: { value: "Second" } });
  finish({});
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reply" }).disabled).toBe(false));
  expect(reply.value).toBe("Second");
});
