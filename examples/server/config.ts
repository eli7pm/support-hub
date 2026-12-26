import type { Plugin } from "@support-hub/core";
import { gmail } from "@support-hub/gmail";
import { hub } from "@support-hub/hub";
import { slack } from "@support-hub/slack";
import { triage, type TriageField } from "@support-hub/triage";
import { zendesk } from "@support-hub/zendesk";

type Env = Record<string, string | undefined>;

// Change these to match your own ticket fields.
export const triageFields: TriageField[] = [
  { key: "priority", label: "Priority", guidance: "Urgent only when the customer's work has stopped.", target: "priority", options: [{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }, { value: "urgent", label: "Urgent" }] },
  { key: "type", label: "Type", guidance: "What kind of request this is.", target: "type", options: [{ value: "question", label: "Question" }, { value: "incident", label: "Incident" }, { value: "problem", label: "Problem" }, { value: "task", label: "Task" }] },
];

export function pluginsFrom(env: Env): Plugin[] {
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`Set ${name} in .env (see .env.example).`);
    return value;
  };
  const list = (name: string) => need(name).split(",").map((v) => v.trim()).filter(Boolean);
  const available: Record<string, () => Plugin> = {
    zendesk: () => zendesk({ subdomain: need("ZENDESK_SUBDOMAIN"), email: need("ZENDESK_EMAIL"), apiToken: need("ZENDESK_API_TOKEN"), appAudience: env.ZENDESK_APP_AUDIENCE, appPublicKey: env.ZENDESK_APP_PUBLIC_KEY?.replaceAll("\\n", "\n") }),
    slack: () => slack({ clientId: need("SLACK_CLIENT_ID"), clientSecret: need("SLACK_CLIENT_SECRET"), signingSecret: need("SLACK_SIGNING_SECRET"), teamId: need("SLACK_TEAM_ID") }),
    hub: () => hub({ google: { clientId: need("GOOGLE_CLIENT_ID"), clientSecret: need("GOOGLE_CLIENT_SECRET") }, allowedDomains: list("ALLOWED_DOMAINS"), adminEmails: list("ADMIN_EMAILS") }),
    triage: () => triage({ fields: triageFields }),
    gmail: () => gmail({ extensionId: need("GMAIL_EXTENSION_ID") }),
  };
  return list("FEATURES").map((name) => {
    if (!Object.hasOwn(available, name)) throw new Error(`"${name}" isn't a feature. Choose from: ${Object.keys(available).join(", ")}.`);
    return available[name]!();
  });
}
