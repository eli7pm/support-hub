# Support Hub

[![Tests](https://github.com/eli7pm/support-hub/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/eli7pm/support-hub/actions/workflows/test.yml)

Tools for support teams around Zendesk, Slack and Gmail. Each one is a plugin, so you turn on only what you need.

![A ticket with the Support Hub sidebar: a Slack thread with a reply from a teammate](docs/ticket.webp)

<details>
<summary>More screenshots: Gmail and the hub page</summary>

![An email with its ticket, triage and internal notes beside it](docs/gmail.webp)

![The hub page, where admins choose allowed channels, mentions and people](docs/hub.webp)

</details>

The screenshots come from the demo. The people and data are made up, and the pages around the sidebar only imitate Zendesk and Gmail.

| Package | What it adds | Needs |
| --- | --- | --- |
| `@support-hub/core` | The server: plugins, sessions, encrypted storage, logs | |
| `@support-hub/zendesk` | Tickets, and a sidebar on each ticket | |
| `@support-hub/slack` | Two-way Slack threads, posted as the agent | |
| `@support-hub/hub` | A page for Google sign-in, people, allowed channels and errors | |
| `@support-hub/triage` | Claude suggests ticket fields; the agent applies them | `zendesk` |
| `@support-hub/gmail` | The ticket behind each email, in a Chrome extension | `zendesk`, `hub` |

`ui` holds the shared components. `testing` has fake versions of Slack, Zendesk, Google and Claude.

```ts
import { createHub } from "@support-hub/core";
import { slack } from "@support-hub/slack";
import { zendesk } from "@support-hub/zendesk";

const hub = createHub({ baseUrl, secret, database: "./data/hub.db", plugins: [zendesk({ /* … */ }), slack({ /* … */ })] });
await hub.listen(4400);
```

If a plugin is missing something it needs, the hub says so when it starts.

## Try it

Needs Node 24.10 or newer and pnpm. The demo uses made-up people and data, and no accounts.

```sh
pnpm install
pnpm demo
```

Open http://localhost:4400/demo.

## Write your own plugin

```ts
import type { Plugin } from "@support-hub/core";

export const hello = (): Plugin => ({
  name: "hello",
  requires: ["tickets"],
  setup({ app, requireAgent, service }) {
    app.get("/api/hello/:ticket", requireAgent, async (req, res) => { res.json(await service("tickets").get(String(req.params.ticket))); });
  },
});
```

Each plugin gets its own `db` (a separate SQLite database) and its own `vault` for encrypting and signing. It can't open another plugin's through the SDK, and `createHub()` doesn't return either.

To work together, plugins share five services: `tickets`, `chat`, `channelPolicy`, `mentionPolicy` and `signIn`. To use another help desk, write a plugin that provides `tickets`.

## Change how it looks

The pages use [shadcn/ui](https://ui.shadcn.com) by default. There are three ways to change them:

1. **Colors and corners:** set shadcn's CSS variables, such as `--primary` and `--radius`, in your own stylesheet.
2. **Another React component library:** pass your parts to `UiProvider`. Anything you leave out stays shadcn.
3. **Your own page in any framework:** build a `hub.js` that calls the hub's `/app/*` API. Requests that change something need the header `x-support-hub: 1`.

```tsx
import { HubPage, hubApi } from "@support-hub/hub/page";
import { UiProvider } from "@support-hub/ui";

createRoot(document.getElementById("root")!).render(
  <UiProvider components={{ Button: MyButton }}><HubPage api={hubApi()} /></UiProvider>,
);
```

Build that into a folder with `hub.js` and `hub.css`, then pass it as `hub({ assetsDir })`. For the ticket sidebar, use `Sidebar` from `@support-hub/zendesk/page`, build `sidebar.js` and `sidebar.css`, and pass `zendesk({ assetsDir })`. The Gmail extension is a separate build, so wrap `GmailSidebar` in `packages/gmail/extension/content.tsx`.

`examples/custom-ui` does this with Radix Themes. Run it with `pnpm demo:custom-ui`.

The pages only load styles from files. A library that adds `<style>` tags while running may be blocked by the security policy.

## Decisions

- **Messages post as the agent.** Each person connects Slack once. Their token is encrypted, and the Slack account must match their work email.
- **Conversations stay in Slack.** The ticket gets a note only when a thread is started, linked or unlinked. Message text isn't stored in the hub.
- **Channels are off until an admin allows them** when the hub page is on.
- **Admins choose who can be mentioned.** People by name are on at first. Each team, `@here` and `@channel` stays off until an admin allows it, and the server checks every message.
- **AI only suggests.** Claude runs when an agent clicks, can only pick from your options, and nothing changes until the agent applies it.
- **Notes can mention agents.** In the Gmail sidebar, a mentioned agent becomes a follower of the ticket, which is how Zendesk notifies them.
- **No passwords in the browser.** Zendesk signs each sidebar visit. The extension gets an 8-hour session, and the hub checks that the person is still an active agent.

## Tests

```sh
pnpm check              # private names, types, unit and integration tests
pnpm test:e2e           # Playwright, using your installed Chrome
pnpm --filter @support-hub/slack test
```

- `packages/*/test`: each package on its own
- `tests/integration`: every combination of plugins
- `tests/e2e`: the demo in a real browser

`pnpm check:names` fails if a word listed in `.private-names` (one per line, not committed) appears in the project.

## Connect real accounts

In `examples/server`, copy `.env.example` to `.env`, choose your `FEATURES`, and run `pnpm build` at the root, then `pnpm start`. It needs an HTTPS address.

- **Slack:** create an app from `slack-manifest.yaml`.
- **Zendesk:** run `pnpm zendesk-app`, add your logos, and upload it as a private app.
- **Gmail:** get an InboxSDK app id, then `HUB_URL=… INBOXSDK_APP_ID=… pnpm --filter @support-hub/gmail build` and load `packages/gmail/dist` in Chrome.
- **Triage:** `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`

## Limits

- Tested against fakes, not yet against real accounts.
- Any active agent can open any ticket through the hub, even if Zendesk limits which tickets they see.
- Triage sends the subject and up to five recent public messages from each side to Claude.
- Files shared in Slack aren't shown.
- Runs as one server with SQLite: `hub.db`, plus one file per plugin, such as `hub.slack.db`. Back up all of them.
- Plugins run in the same program, so separate storage prevents mistakes but doesn't stop a malicious plugin. Install only ones you trust.
- Plugins share the list of people and the error log.
- The packages aren't set up for publishing to npm yet.

## License

[MIT](LICENSE). The components in `packages/ui/src/components/ui` come from shadcn/ui, also under [MIT](packages/ui/src/components/ui/LICENSE).

Not affiliated with Zendesk, Slack, Google or Anthropic.
