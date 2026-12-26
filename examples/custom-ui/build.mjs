import { buildPage } from "@support-hub/ui/build";

await buildPage({ entries: ["web/hub.tsx", "web/sidebar.tsx"], css: { "web/hub.css": "hub.css", "web/sidebar.css": "sidebar.css" }, outdir: "public" });
