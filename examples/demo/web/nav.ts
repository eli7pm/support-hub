const pages = [["/demo", "Ticket"], ["/demo/gmail", "Gmail"], ["/", "Hub page"]] as const;

/** One menu for every demo page, whether the server or React draws it. */
export const navHtml = (current: string) => `<nav aria-label="Demo pages" class="flex h-9 shrink-0 items-center gap-4 bg-indigo-950 px-4 font-sans text-xs text-indigo-200"><span>Demo with made-up people and data</span>${pages
  .map(([href, name]) => `<a href="${href}"${href === current ? ' aria-current="page"' : ""} class="underline-offset-4 hover:underline aria-[current]:font-semibold aria-[current]:text-white">${name}</a>`).join("")}</nav>`;
