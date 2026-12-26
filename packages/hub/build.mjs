import { buildPage } from "@support-hub/ui/build";

await buildPage({ entries: ["web/hub.tsx"], css: { "web/hub.css": "hub.css" }, outdir: "public" });
