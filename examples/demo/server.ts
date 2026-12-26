import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import express from "express";
import { createHub, escapeHtml, type Plugin } from "@support-hub/core";
import { gmail } from "@support-hub/gmail";
import { hub } from "@support-hub/hub";
import { slack } from "@support-hub/slack";
import { appAudience, appPublicKey, extensionId, FakeWorld, googleApp, signSlackEvent, slackApp, triageFields, zendeskAccount, zendeskToken } from "@support-hub/testing";
import { triage } from "@support-hub/triage";
import { zendesk } from "@support-hub/zendesk";
import { navHtml } from "./web/nav.ts";

const port = Number(process.env.PORT ?? 4400);
const baseUrl = `http://localhost:${port}`;
const world = new FakeWorld();
// DEMO_UI=custom shows the same pages built with another component library.
const customUi = process.env.DEMO_UI === "custom";
const sidebarDir = customUi ? fileURLToPath(new URL("../custom-ui/public", import.meta.url)) : undefined;
const hubDir = fileURLToPath(new URL(customUi ? "./public/hub-custom" : "./public/hub", import.meta.url));
const publicDir = fileURLToPath(new URL("./public", import.meta.url));
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/demo/assets/demo.css"></head><body>${body}</body></html>`;

const demo: Plugin = {
  name: "demo",
  setup({ app, agentToken }) {
    app.use("/demo", (_req, res, next) => { res.set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https:; connect-src 'self'; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"); next(); });
    app.use("/demo/assets", express.static(publicDir));
    app.get("/demo", async (_req, res) => {
      res.send(page("Ticket demo", `<div id="root"></div><form id="open" method="post" action="/zendesk/sidebar?ticket=1042" target="sidebar"><input type="hidden" name="token" value="${await zendeskToken(1)}"></form><script type="module" src="/demo/assets/ticket.js"></script>`));
    });
    app.get("/demo/ticket", (_req, res) => {
      const ticket = world.tickets.find((t) => t.id === 1042);
      const name = (id: number) => world.zendeskUsers.find((u) => u.id === id)?.name ?? "Support Hub";
      const category = triageFields[0]!.options.find((o) => o.value === ticket.custom_fields[0].value)?.label ?? null;
      res.json({ ...ticket, category, requester: name(ticket.requester_id), assignee: name(ticket.assignee_id), comments: world.comments.get(1042)!.map((c) => ({ id: c.id, author: name(c.author_id), public: c.public, text: c.plain_body, at: c.created_at })) });
    });
    app.get("/demo/gmail", (_req, res) => { res.send(page("Gmail demo", `<div id="root"></div><script type="module" src="/demo/assets/gmail.js"></script>`)); });
    app.get("/demo/gmail/token", (_req, res) => { res.json({ token: agentToken({ email: "sam@acme.example", name: "Sam Rivera" }) }); });
    for (const service of ["google", "slack"]) {
      app.get(`/demo/${service}`, (req, res) => {
        const links = world.slackUsers.map((u) => `<li><a class="underline underline-offset-4" href="/auth/${service}/callback?${escapeHtml(new URLSearchParams({ code: u.profile.email, state: String(req.query.state) }).toString())}">Continue as ${u.real_name}</a></li>`);
        res.send(page(`Pretend ${service} sign-in`, `${navHtml("")}<main class="p-8"><h1 class="text-xl font-semibold">Pretend ${service} sign-in</h1><ul class="mt-4 grid gap-2">${links.join("")}</ul></main>`));
      });
    }
  },
};

const app = createHub({
  baseUrl, secret: randomBytes(32).toString("hex"), fetch: world.fetch,
  log: (line) => { if (line.level !== "info") console.log(JSON.stringify(line)); },
  plugins: [
    zendesk({ ...zendeskAccount, appPublicKey, appAudience, frameAncestors: "'self'", assetsDir: sidebarDir }),
    slack({ ...slackApp, authorizeUrl: `${baseUrl}/demo/slack` }),
    hub({ google: { ...googleApp, authorizeUrl: `${baseUrl}/demo/google` }, allowedDomains: ["acme.example"], adminEmails: ["sam@acme.example", "lena@acme.example"], allowedChannels: [{ id: "C1", name: "engineering-help" }], allowedMentions: [{ id: "people", name: "people" }, { id: "S1", name: "on-call" }], assetsDir: hubDir }),
    triage({ fields: triageFields, client: new Anthropic({ apiKey: "demo", fetch: world.fetch }) }),
    gmail({ extensionId }),
    demo,
  ],
});

const seen = new Set<string>();
setInterval(() => {
  for (const [key, messages] of world.messages) {
    const last = messages.at(-1)!;
    if (last.user === "U2" || seen.has(last.ts)) continue;
    seen.add(last.ts);
    const [channel, threadTs] = key.split(":") as [string, string];
    setTimeout(() => {
      const reply = world.addReply(channel, threadTs, "U2", "I can reproduce it, looking now :eyes:");
      void fetch(`${baseUrl}/slack/events`, { method: "POST", ...signSlackEvent({ type: "message", channel, ts: reply.ts, thread_ts: threadTs }) });
    }, 1000);
  }
}, 250);

await app.listen(port, "localhost");
console.log(`Support Hub demo: ${baseUrl}/demo`);
