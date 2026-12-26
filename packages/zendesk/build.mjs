import { buildPage } from "@support-hub/ui/build";

await buildPage({ entries: ["web/sidebar.tsx"], css: { "web/sidebar.css": "sidebar.css" }, outdir: "public" });
