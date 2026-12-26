import { fileURLToPath } from "node:url";
import express from "express";
import { importSPKI, jwtVerify } from "jose";
import { contentSecurityPolicy, escapeHtml, HttpError, type Plugin } from "@support-hub/core";
import { isAgent, type ZendeskAccount, ZendeskClient } from "./client.ts";

export type ZendeskOptions = ZendeskAccount & {
  /** From GET /api/v2/apps/{app_id}/public_key.pem. Only the sidebar needs these two. */
  appPublicKey?: string;
  appAudience?: string;
  /** Sites allowed to show the sidebar. Defaults to your Zendesk. */
  frameAncestors?: string;
  /** Folder with your own sidebar.js and sidebar.css, served in place of the built-in sidebar. */
  assetsDir?: string;
};

const publicDir = fileURLToPath(new URL("../public", import.meta.url));

export function zendesk(options: ZendeskOptions): Plugin {
  return {
    name: "zendesk",
    provides: ["tickets"],
    setup(ctx) {
      const client = new ZendeskClient(options, ctx.fetch);
      ctx.provide("tickets", client);
      ctx.app.use("/zendesk/assets", express.static(options.assetsDir ?? publicDir, { index: false }));

      ctx.app.post("/zendesk/sidebar", async (req, res) => {
        if (!options.appPublicKey || !options.appAudience) throw new HttpError(503, "The Zendesk sidebar isn't set up yet.");
        const key = await importSPKI(options.appPublicKey, "RS256");
        const subject = await jwtVerify(String(req.body?.token ?? ""), key, {
          algorithms: ["RS256"], audience: options.appAudience, issuer: `${options.subdomain}.zendesk.com`, requiredClaims: ["exp", "sub"],
        }).then((r) => r.payload.sub!, () => { throw new HttpError(401, "Zendesk sign-in failed. Reload the ticket."); });
        const id = /\/users\/(\d+)(?:\.json)?$/.exec(subject)?.[1];
        const user = id ? await client.userById(id) : undefined;
        if (!user || !isAgent(user)) throw new HttpError(403, "Only active agents can use this app.");
        const agent = ctx.people.seen({ email: user.email, name: user.name });
        res.set("Content-Security-Policy", contentSecurityPolicy(options.frameAncestors ?? `https://${options.subdomain}.zendesk.com`, "https://static.zdassets.com"));
        res.type("html").send(`<!doctype html><html lang="en" data-session="${escapeHtml(ctx.agentToken(agent))}" data-features="${escapeHtml(ctx.features.join(","))}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Support Hub</title><link rel="stylesheet" href="/zendesk/assets/sidebar.css"></head>
<body><div id="root"></div><script type="module" src="/zendesk/assets/sidebar.js"></script></body></html>`);
      });
    },
  };
}

export function zendeskAppManifest(input: { hubUrl: string; authorName: string; authorEmail: string; version?: string }) {
  return {
    name: "Support Hub", author: { name: input.authorName, email: input.authorEmail }, version: input.version ?? "0.1.0", frameworkVersion: "2.0", defaultLocale: "en", private: true, signedUrls: true,
    location: { support: { ticket_sidebar: { url: `${input.hubUrl.replace(/\/$/, "")}/zendesk/sidebar`, flexible: true } } },
  };
}
