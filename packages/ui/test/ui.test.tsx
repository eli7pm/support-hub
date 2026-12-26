// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, Checkbox, cn, httpApi, LinkButton, Problem, Section, Select, UiProvider, useAction, useLoad } from "@support-hub/ui";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("lets later classes win, and turns a link into a button", () => {
  expect(cn("px-2", false, "px-4")).toBe("px-4");
  render(<LinkButton href="/x">Go</LinkButton>);
  expect(screen.getByRole("link", { name: "Go" }).className).toContain("bg-primary");
});
it("doesn't submit forms by accident", () => { render(<Button>Ok</Button>); expect(screen.getByRole("button").getAttribute("type")).toBe("button"); });

it("uses shadcn parts by default", () => {
  const onChange = vi.fn();
  render(<><Select aria-label="Size" value="" placeholder="Not set" options={[{ value: "s", label: "Small" }]} onChange={onChange} /><Checkbox label="Also" checked={false} onChange={onChange} /><Problem>{""}</Problem></>);
  expect(screen.getByRole("option", { name: "Not set" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Size"), { target: { value: "s" } });
  fireEvent.click(screen.getByLabelText("Also"));
  expect(onChange.mock.calls).toEqual([["s"], [true]]);
  expect(screen.queryByRole("alert")).toBeNull();
});
it("swaps only the parts you replace, and nested providers add up", () => {
  render(
    <UiProvider components={{ Button: ({ children }) => <button type="button">mine: {children}</button> }}>
      <UiProvider components={{ Section: ({ title, children }) => <fieldset><legend>{title}</legend>{children}</fieldset> }}>
        <Section title="Tools"><Button>Go</Button><LinkButton href="/x">Link</LinkButton></Section>
      </UiProvider>
    </UiProvider>);
  expect(screen.getByRole("group", { name: "Tools" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "mine: Go" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Link" }).dataset.slot).toBe("button");
});

describe("httpApi", () => {
  it("sends headers and JSON, and passes on error messages and codes", async () => {
    const fake = vi.fn(async (_url: string, _init: any) => Response.json({ error: "Nope", code: "c" }, { status: 409 }));
    vi.stubGlobal("fetch", fake);
    await expect(httpApi({ a: "b" }).request("POST", "/x", { n: 1 })).rejects.toMatchObject({ message: "Nope", code: "c" });
    expect(fake.mock.calls[0]![1]).toMatchObject({ body: '{"n":1}', headers: { a: "b", "content-type": "application/json" } });
  });
  it("reports live changes, even when an event arrives in pieces", async () => {
    const pieces = ["event: ready\ndata: {}\n\nevent: cha", "nged\ndata: {}\n\n"];
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start(c) { pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } })));
    const onChange = vi.fn();
    await httpApi({}).live!("/live", onChange, new AbortController().signal);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

it("ignores an old answer that arrives late, and shows action problems", async () => {
  const waiting: Record<string, (value: string) => void> = {};
  function Test({ id }: { id: string }) {
    const { data } = useLoad(() => new Promise<string>((resolve) => { waiting[id] = resolve; }), [id]);
    const { problem, run } = useAction();
    return <><p>{data}</p><Button onClick={() => run(async () => { throw new Error("Broke"); })}>Try</Button><Problem>{problem}</Problem></>;
  }
  const { rerender } = render(<Test id="old" />);
  rerender(<Test id="new" />);
  waiting.new!("new answer");
  await screen.findByText("new answer");
  waiting.old!("old answer");
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(screen.queryByText("old answer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Broke");
});
