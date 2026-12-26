import { cp, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { buildPage } from "@support-hub/ui/build";

const hubUrl = new URL(process.env.HUB_URL ?? "http://localhost:4400").origin;
const require = createRequire(import.meta.url);
const define = { HUB_URL: JSON.stringify(hubUrl), INBOXSDK_APP_ID: JSON.stringify(process.env.INBOXSDK_APP_ID ?? ""), "process.env.NODE_ENV": '"production"' };

await mkdir("dist", { recursive: true });
await Promise.all([
  buildPage({ entries: [], css: { "web/sidebar.css": "sidebar.css" }, outdir: "dist" }),
  build({ entryPoints: ["extension/background.ts", "extension/content.tsx"], outdir: "dist", bundle: true, minify: true, format: "esm", target: "chrome120", jsx: "automatic", define, logLevel: "warning" }),
  cp(require.resolve("@inboxsdk/core/pageWorld.js"), "dist/pageWorld.js"),
  cp("extension/icon.svg", "dist/icon.svg"),
  // Content scripts can't be modules, so this small one loads the real one.
  writeFile("dist/loader.js", `import(chrome.runtime.getURL("content.js"));\n`),
  writeFile("dist/manifest.json", JSON.stringify({
    manifest_version: 3, name: "Support Hub for Gmail", version: "0.1.0", description: "The ticket behind each email, next to it.",
    permissions: ["identity", "scripting", "storage"], host_permissions: ["https://mail.google.com/*", `${hubUrl}/*`],
    background: { service_worker: "background.js", type: "module" },
    content_scripts: [{ matches: ["https://mail.google.com/*"], js: ["loader.js"], run_at: "document_end" }],
    web_accessible_resources: [{ matches: ["https://mail.google.com/*"], resources: ["content.js", "sidebar.css", "icon.svg"] }],
    ...(process.env.EXTENSION_KEY && { key: process.env.EXTENSION_KEY }),
  }, null, 2)),
]);
