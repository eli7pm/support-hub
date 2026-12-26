import { mkdirSync, writeFileSync } from "node:fs";
import { zendeskAppManifest } from "@support-hub/zendesk";

const { BASE_URL, APP_AUTHOR_NAME, APP_AUTHOR_EMAIL } = process.env;
if (!BASE_URL || !APP_AUTHOR_NAME || !APP_AUTHOR_EMAIL) throw new Error("Set BASE_URL, APP_AUTHOR_NAME and APP_AUTHOR_EMAIL in .env.");
mkdirSync("dist/zendesk-app/translations", { recursive: true });
mkdirSync("dist/zendesk-app/assets", { recursive: true });
writeFileSync("dist/zendesk-app/manifest.json", JSON.stringify(zendeskAppManifest({ hubUrl: BASE_URL, authorName: APP_AUTHOR_NAME, authorEmail: APP_AUTHOR_EMAIL }), null, 2));
writeFileSync("dist/zendesk-app/translations/en.json", JSON.stringify({ app: { name: "Support Hub", short_description: "Your team's tools on each ticket", long_description: "Slack threads and triage next to the ticket.", installation_instructions: "Upload as a private app." } }, null, 2));
console.log("Wrote dist/zendesk-app. Add your logo files to assets/, zip the contents and upload it as a private app.");
