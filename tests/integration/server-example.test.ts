import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { userScopes } from "../../packages/slack/src/index.ts";
import { pluginsFrom } from "../../examples/server/config.ts";

const zendesk = { ZENDESK_SUBDOMAIN: "a", ZENDESK_EMAIL: "a@example.com", ZENDESK_API_TOKEN: "t" };

it("turns on only the chosen features, and only asks for their settings", () => {
  expect(pluginsFrom({ FEATURES: "zendesk", ...zendesk }).map((p) => p.name)).toEqual(["zendesk"]);
  expect(() => pluginsFrom({ FEATURES: "zendesk,slack", ...zendesk })).toThrow("Set SLACK_CLIENT_ID");
  expect(() => pluginsFrom({ FEATURES: "zendesk,fax", ...zendesk })).toThrow('"fax" isn\'t a feature');
});
it("asks Slack for the same access in the manifest and the code", () => {
  const manifest = readFileSync(new URL("../../examples/server/slack-manifest.yaml", import.meta.url), "utf8");
  expect(/user: \[(.+)\]/.exec(manifest)![1]!.split(", ").sort()).toEqual([...userScopes].sort());
});
