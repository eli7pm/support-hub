import { describe, expect, it } from "vitest";
import { createHub, HttpError, type Plugin, redact, requireTicketId, Vault } from "@support-hub/core";
import { hubSecret } from "@support-hub/testing";
import { startHub } from "@support-hub/testing/harness";

const plugin = (name: string, extra: Partial<Plugin> = {}): Plugin => ({ name, setup: () => {}, ...extra });
const create = (plugins: Plugin[]) => createHub({ baseUrl: "http://hub.test", secret: hubSecret, plugins, log: () => {} });

describe("vault", () => {
  const vault = new Vault(hubSecret);
  it("encrypts, and notices changes", () => {
    const secret = vault.encrypt("xoxp-1");
    expect(secret).not.toContain("xoxp");
    expect(vault.decrypt(secret)).toBe("xoxp-1");
    expect(() => vault.decrypt(`${secret.slice(0, -2)}${secret.endsWith("AA") ? "BB" : "AA"}`)).toThrow();
  });
  it("only accepts a token for its purpose, unchanged and in time", () => {
    const token = vault.sign("a", { email: "x" }, 60);
    expect(vault.verify("a", token)).toMatchObject({ email: "x" });
    expect(vault.verify("b", token)).toBeUndefined();
    expect(vault.verify("a", `x${token}`)).toBeUndefined();
    expect(vault.verify("a", vault.sign("a", {}, -1))).toBeUndefined();
    expect(vault.verify("a", undefined)).toBeUndefined();
  });
  it("refuses a short secret", () => expect(() => new Vault("short")).toThrow("32"));
});

describe("plugins", () => {
  it("explains what's missing, doubled or conflicting", () => {
    expect(() => create([plugin("triage", { requires: ["tickets"] })])).toThrow('The "triage" plugin needs a plugin that provides: tickets.');
    expect(() => create([plugin("a"), plugin("a")])).toThrow("added twice");
    expect(() => create([plugin("a", { provides: ["tickets"] }), plugin("b", { provides: ["tickets"] })])).toThrow("Use one of them");
  });
  it("runs with no plugins, or with your own", async () => {
    const hub = await startHub([plugin("hello", { setup: (ctx) => { ctx.app.get("/hello", ctx.requireAgent, (req, res) => { res.json(req.agent); }); } })]);
    expect((await hub.request("GET", "/healthz")).data).toEqual({ ok: true, features: ["hello"] });
    expect((await hub.request("GET", "/hello")).status).toBe(401);
    expect((await hub.request("GET", "/hello", { as: { email: "a@b.c", name: "A" } })).data).toEqual({ email: "a@b.c", name: "A" });
    await hub.close();
  });
});

describe("errors", () => {
  it("keeps details private, stores them redacted, and answers with a request id", async () => {
    const hub = await startHub([plugin("bad", { setup: ({ app }) => {
      app.get("/crash", () => { throw new Error("used xoxp-123-secret"); });
      app.get("/expected", () => { throw new HttpError(409, "Nope.", "nope"); });
    } })]);
    const crash = await hub.request("GET", "/crash");
    expect(crash).toMatchObject({ status: 502, data: { error: "Something went wrong. Try again.", requestId: crash.headers.get("x-request-id") } });
    expect((await hub.request("GET", "/expected")).data).toMatchObject({ error: "Nope.", code: "nope" });
    expect((await hub.request("POST", "/expected", { headers: { "content-type": "application/json" } })).status).toBe(404);
    const [stored] = hub.ctx.log.recentErrors("crash");
    expect(stored!.details).toContain("[redacted]");
    expect(stored!.details).not.toContain("xoxp");
    expect(hub.ctx.log.recentErrors("nothing like it")).toEqual([]);
    await hub.close();
  });
  it("redacts by key and by value", () => expect(redact({ apiToken: "x", list: ["Bearer abc.def"], ok: 1 })).toEqual({ apiToken: "[redacted]", list: ["[redacted]"], ok: 1 }));
  it("checks ticket numbers", () => { expect(requireTicketId("12")).toBe("12"); expect(() => requireTicketId("1/../2")).toThrow(); });
});
