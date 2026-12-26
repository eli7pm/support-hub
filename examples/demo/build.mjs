import { buildPage } from "@support-hub/ui/build";

await Promise.all([
  buildPage({ entries: ["web/ticket.tsx", "web/gmail.tsx"], css: { "web/demo.css": "demo.css" }, outdir: "public" }),
  ...["hub", "hub-custom"].map((name) => buildPage({ entries: [`web/${name}/hub.tsx`], css: { [`web/${name}/hub.css`]: "hub.css" }, outdir: `public/${name}` })),
]);
