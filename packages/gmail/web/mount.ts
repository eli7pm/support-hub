import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";

/** Renders inside a shadow root, which keeps our styles out of the page and the page's out of ours. */
export function mount(node: ReactNode, cssUrl: string, host = document.createElement("div")) {
  const shadow = host.attachShadow({ mode: "open" });
  const style = Object.assign(document.createElement("link"), { rel: "stylesheet", href: cssUrl });
  const container = document.createElement("div");
  shadow.append(style, container);
  void registerProperties(cssUrl).catch(() => {});
  const root = createRoot(container);
  root.render(node);
  return { host, unmount: () => root.unmount() };
}

let registered: Promise<void> | undefined;

// Browsers ignore @property inside a shadow root, and Tailwind's borders and shadows depend on it.
function registerProperties(cssUrl: string): Promise<void> {
  return (registered ??= fetch(cssUrl).then(async (response) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(propertyRules(await response.text()));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }));
}

export const propertyRules = (css: string): string => (css.match(/@property\s+--[\w-]+\s*\{[^}]*\}/g) ?? []).join("\n");
