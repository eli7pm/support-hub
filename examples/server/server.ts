import { createHub } from "@support-hub/core";
import { pluginsFrom } from "./config.ts";

const { BASE_URL, HUB_SECRET, DATABASE_PATH = "./data/hub.db", PORT = "4400" } = process.env;
if (!BASE_URL || !HUB_SECRET) throw new Error("Set BASE_URL and HUB_SECRET in .env (see .env.example).");
const hub = createHub({ baseUrl: BASE_URL, secret: HUB_SECRET, database: DATABASE_PATH, plugins: pluginsFrom(process.env) });
await hub.listen(Number(PORT));
console.log(`Support Hub on port ${PORT} with: ${hub.features.join(", ")}`);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void hub.close().then(() => process.exit(0)));
