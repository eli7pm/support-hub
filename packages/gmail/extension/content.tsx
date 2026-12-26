import * as InboxSDK from "@inboxsdk/core";
import { type Api, ApiError } from "@support-hub/ui";
import { GmailSidebar, MacroPicker } from "../web/GmailSidebar.tsx";
import { mount } from "../web/mount.ts";

declare const INBOXSDK_APP_ID: string;

const ask = async (message: object): Promise<any> => {
  const reply = await chrome.runtime.sendMessage({ app: "support-hub", ...message });
  if (reply?.error) throw new ApiError(reply.error, reply.code);
  return reply?.data;
};
const api: Api = { request: (method, path, body) => ask({ type: "request", method, path, body }) };

const cssUrl = chrome.runtime.getURL("sidebar.css");

const sdk = await InboxSDK.load(2, INBOXSDK_APP_ID);
const iconUrl = chrome.runtime.getURL("icon.svg");

sdk.Conversations.registerThreadViewHandler(async (view) => {
  const thread = await view.getThreadIDAsync();
  const first = view.getMessageViewsAll()[0];
  const loaded = view.getMessageViews();
  const source = first?.isLoaded() ? first : loaded[0];
  const conversation = { thread, subject: view.getSubject() || "(no subject)", requester: source?.getSender().emailAddress ?? "", text: source?.getBodyElement().innerText.trim() ?? "" };
  const { host, unmount } = mount(<GmailSidebar api={api} conversation={conversation} onSignIn={() => ask({ type: "sign-in" })} />, cssUrl);
  view.addSidebarContentPanel({ title: "Support Hub", iconUrl, el: host });
  view.on("destroy", unmount);
});

sdk.Compose.registerComposeViewHandler((compose) => {
  compose.addButton({
    title: "Support Hub macros", iconUrl, hasDropdown: true,
    onClick: ({ dropdown }) => {
      if (!dropdown) return;
      const thread = compose.getThreadID();
      const { host, unmount } = mount(thread ? <MacroPicker api={api} thread={thread} onInsert={(text) => { compose.insertTextIntoBodyAtCursor(text); dropdown.close(); }} /> : <p>Macros work in replies.</p>, cssUrl);
      dropdown.el.append(host);
      dropdown.on("destroy", unmount);
    },
  });
});
