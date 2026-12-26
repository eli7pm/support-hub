import { expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import type { Plugin } from "@support-hub/core";
import { gmail } from "@support-hub/gmail";
import { hub } from "@support-hub/hub";
import { slack } from "@support-hub/slack";
import { extensionId, FakeWorld, googleApp, slackApp, triageFields, zendeskAccount } from "@support-hub/testing";
import { startHub } from "@support-hub/testing/harness";
import { triage } from "@support-hub/triage";
import { zendesk } from "@support-hub/zendesk";

const make: Record<string, () => Plugin> = {
  zendesk: () => zendesk(zendeskAccount),
  slack: () => slack(slackApp),
  hub: () => hub({ google: googleApp, allowedDomains: ["acme.example"], adminEmails: ["sam@acme.example", "lena@acme.example"] }),
  triage: () => triage({ fields: triageFields, client: new Anthropic({ apiKey: "test" }) }),
  gmail: () => gmail({ extensionId }),
};
const names = Object.keys(make);
const needs: Record<string, string[]> = { triage: ["zendesk"], gmail: ["zendesk", "hub"] };
const probes: Record<string, string> = { slack: "/api/slack/status", triage: "/api/triage/tickets/1042", gmail: "/api/gmail/session", hub: "/app/me", zendesk: "/zendesk/sidebar" };
const combinations = Array.from({ length: 2 ** names.length }, (_, bits) => names.filter((_name, i) => bits & (1 << i)));

it.each(combinations.map((c) => [c.join(" + ") || "nothing", c] as const))("%s", async (_title, chosen) => {
  const plugins = chosen.map((name) => make[name]!());
  if (chosen.some((name) => needs[name]?.some((other) => !chosen.includes(other)))) {
    await expect(startHub(plugins)).rejects.toThrow("needs a plugin that provides");
    return;
  }
  const running = await startHub(plugins.reverse(), new FakeWorld());
  expect((await running.request("GET", "/healthz")).data.features.sort()).toEqual([...chosen].sort());
  for (const name of names) {
    const { status } = await running.request(name === "zendesk" ? "POST" : "GET", probes[name]!, name === "zendesk" ? { body: {} } : {});
    expect([name, status]).toEqual([name, chosen.includes(name) ? (name === "zendesk" ? 503 : 401) : 404]);
  }
  await running.close();
});
