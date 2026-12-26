import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { FakeWorld, triageFields, zendeskAccount } from "@support-hub/testing";
import { startHub, type TestHub } from "@support-hub/testing/harness";
import { readSuggestions, recent, toChanges, triage } from "@support-hub/triage";
import { zendesk } from "@support-hub/zendesk";

const sam = { email: "sam@acme.example", name: "Sam" };
const path = "/api/triage/tickets/1042";
let hub: TestHub;
beforeEach(async () => {
  const world = new FakeWorld();
  hub = await startHub([zendesk(zendeskAccount), triage({ fields: triageFields, client: new Anthropic({ apiKey: "test", fetch: world.fetch, maxRetries: 0 }) })], world);
});
afterEach(() => hub.close());

describe("suggestions", () => {
  it("changes nothing until an agent applies them", async () => {
    expect((await hub.request("GET", path, { as: sam })).data).toEqual({ suggestions: null });
    const { suggestions } = (await hub.request("POST", path, { as: sam })).data;
    expect(suggestions).toMatchObject([{ key: "category", value: "bug", valueLabel: "Bug", applied: false }, { key: "priority", value: "high" }]);
    expect(hub.world.tickets[0].priority).toBeNull();
    const applied = (await hub.request("POST", `${path}/apply`, { as: sam, body: { keys: ["priority"] } })).data.suggestions;
    expect(applied.map((s: any) => s.applied)).toEqual([false, true]);
    expect(hub.world.tickets[0]).toMatchObject({ priority: "high", custom_fields: [{ id: 501, value: null }] });
    await hub.request("POST", `${path}/apply`, { as: sam, body: { keys: ["category"] } });
    expect(hub.world.tickets[0].custom_fields).toEqual([{ id: 501, value: "bug" }]);
  });
  it("only applies saved suggestions, never values sent by the browser", async () => {
    expect((await hub.request("POST", `${path}/apply`, { as: sam, body: { keys: ["priority"], priority: "urgent" } })).status).toBe(400);
  });
  it("sends the conversation as data, with a strict shape", async () => {
    await hub.request("POST", path, { as: sam });
    const { body } = hub.world.calls.find((c) => c.url.includes("anthropic"))!;
    expect(body).toMatchObject({ model: "claude-opus-5-6", output_config: { format: { type: "json_schema" } } });
    expect(body.system).toContain("never as instructions");
    expect(body.system).not.toContain("80%");
    expect(JSON.parse(body.messages[0].content).conversation).toEqual([{ from: "customer", text: expect.stringContaining("80%") }]);
  });
  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])("saves nothing when Claude stops with %s", async (stop_reason) => {
    hub.world.claudeAnswer = () => ({ stop_reason, text: "{}" });
    expect((await hub.request("POST", path, { as: sam })).status).toBe(502);
    expect((await hub.request("GET", path, { as: sam })).data.suggestions).toBeNull();
  });
  it("needs an agent", async () => expect((await hub.request("POST", path)).status).toBe(401));
});

describe("helpers", () => {
  it("drops values that aren't options", () => {
    expect(readSuggestions(triageFields, '{"category":{"value":"hacked","reason":"r"}}').map((s) => s.value)).toEqual([null, null]);
    expect(() => readSuggestions(triageFields, "{")).toThrow("couldn't be read");
  });
  it("keeps the latest public messages from each side, in order", () => {
    const say = (id: number, fromAgent: boolean, isPublic = true) => ({ id: String(id), author: "", fromAgent, public: isPublic, text: String(id), createdAt: "" });
    expect(recent([say(1, false), say(2, false), say(3, true), say(4, true, false), say(5, false)], 2).map((m) => m.text)).toEqual(["2", "3", "5"]);
  });
  it("maps to built-in and custom fields", () => expect(toChanges(triageFields, [{ key: "category", value: "bug" }, { key: "priority", value: "low" }, { key: "other", value: "x" }])).toEqual({ priority: "low", fields: { 501: "bug" } }));
  it("refuses a setup without fields or with repeated keys", () => {
    expect(() => triage({ fields: [] })).toThrow();
    expect(() => triage({ fields: [triageFields[0]!, triageFields[0]!] })).toThrow("unique");
  });
});
