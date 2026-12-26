import { navHtml } from "./nav.ts";

export const DemoBar = () => <div className="contents" dangerouslySetInnerHTML={{ __html: navHtml(location.pathname) }} />;

export const Avatar = ({ name, className = "" }: { name: string; className?: string }) => (
  <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-full text-sm font-medium text-white ${className}`}>{name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span>
);
