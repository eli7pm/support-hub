import { expect, it } from "vitest";
import { FakeWorld } from "@support-hub/testing";

it("fails loudly on a call nobody faked", async () => {
  const world = new FakeWorld();
  expect((await world.fetch("https://unknown.example")).status).toBe(599);
  expect((await world.fetch("https://acme.zendesk.com/api/v2/tickets/1042/nothing.json")).status).toBe(599);
});
it("can take a service down, and remembers calls", async () => {
  const world = new FakeWorld();
  world.failing.add("slack.com");
  expect((await world.fetch("https://slack.com/api/users.list", { method: "POST" })).status).toBe(500);
  expect(world.calls).toMatchObject([{ method: "POST", url: "https://slack.com/api/users.list" }]);
});
