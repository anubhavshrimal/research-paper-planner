import type { MouseEvent } from "react";

const PATHS = {
  chat: "M4 5h16v11H9l-5 4z",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  folder: "M3 6h7l2 2h9v11H3z",
  spark: "M12 3l2.2 6.3L20 12l-5.8 2.7L12 21l-2.2-6.3L4 12l5.8-2.7z",
  people:
    "M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.5a3 3 0 010 5M17.5 14.5c2 .8 3.5 2.9 3.5 5.5",
  back: "M15 5l-7 7 7 7",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7 7h10v10H7z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  down: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
  download: "M12 4v12M7 11l5 5 5-5M5 20h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  fork: "M6 4v5c0 3 6 3 6 6v5M18 4v5c0 3-6 3-6 6M6 4h.01M18 4h.01",
  check: "M5 12l5 5 9-10",
  undo: "M9 7L4 12l5 5M4 12h10a5 5 0 010 10h-2",
  close: "M6 6l12 12M18 6L6 18",
  quote: "M9 7H5v6h4v-2c0 3-1 5-3 6M19 7h-4v6h4v-2c0 3-1 5-3 6",
  star: "M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.7-5 2.7 1.1-5.5L4 9.7 9.6 9z",
  side: "M4 5h16v14H4zM14 5v14",
  expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  book: "M5 4h10a4 4 0 014 4v12H9a4 4 0 01-4-4z",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5M12 8h.01",
};
export type IconName = keyof typeof PATHS;
export function Icon({ name, fill }: { name: IconName; fill?: boolean }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
export function IconButton({
  name,
  label,
  onClick,
  disabled,
  fill,
}: {
  name: IconName;
  label: string;
  onClick(e: MouseEvent): void;
  disabled?: boolean;
  fill?: boolean;
}) {
  return (
    <button type="button" className="ib" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <Icon name={name} fill={fill ?? false} />
    </button>
  );
}

export function IconLink({
  name,
  label,
  href,
  newTab,
}: {
  name: IconName;
  label: string;
  href: string;
  newTab?: boolean;
}) {
  const inNewTab = newTab ? { target: "_blank", rel: "noreferrer" } : {};
  return (
    <a className="ib" href={href} aria-label={label} title={label} {...inNewTab}>
      <Icon name={name} />
    </a>
  );
}
