// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "@support-hub/ui";
import { HubPage } from "../web/HubPage.tsx";

afterEach(cleanup);
const me = { email: "sam@acme.example", name: "Sam", admin: false, features: ["hub"], slack: null };
const api = (answers: Record<string, any>) => ({ request: vi.fn(async (method: string, path: string, _body?: unknown): Promise<any> => { const a = answers[`${method} ${path}`] ?? []; if (a instanceof Error) throw a; return a; }) });

it("offers sign-in", async () => {
  render(<HubPage api={api({ "GET /app/me": new ApiError("Sign in", "signed_out") })} />);
  expect((await screen.findByRole("link", { name: "Sign in with Google" })).getAttribute("href")).toBe("/auth/google");
});
it("hides admin tools, and Slack when it's off", async () => {
  render(<HubPage api={api({ "GET /app/me": me })} />);
  await screen.findByText("Signed in as Sam.");
  expect(screen.queryByText("People")).toBeNull();
  expect(screen.queryByText("Slack")).toBeNull();
});
it("lets an admin invite someone and shows the link when Slack is off", async () => {
  const fake = api({ "GET /app/me": { ...me, admin: true }, "POST /app/invites": { delivered: false, link: "https://hub.example" } });
  render(<HubPage api={fake} />);
  fireEvent.change(await screen.findByLabelText("Email to invite"), { target: { value: "priya@acme.example" } });
  fireEvent.click(screen.getByRole("button", { name: "Invite" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("https://hub.example"));
  expect(fake.request).toHaveBeenCalledWith("POST", "/app/invites", { email: "priya@acme.example", admin: false });
});
