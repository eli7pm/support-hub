import "@inboxsdk/core/background.js";
import { createBackground } from "./background-core.ts";

declare const HUB_URL: string;

const background = createBackground({
  hubUrl: HUB_URL,
  session: chrome.storage.session as any,
  fetch: (...args) => fetch(...args),
  authorize: (url) => chrome.identity.launchWebAuthFlow({ url, interactive: true }),
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith("https://mail.google.com/") || message?.app !== "support-hub") return;
  const work = message.type === "sign-in" ? background.signIn() : background.request(message.method, message.path, message.body);
  work.then(reply, () => reply({ error: "Support Hub can't be reached. Check your connection." }));
  return true;
});
