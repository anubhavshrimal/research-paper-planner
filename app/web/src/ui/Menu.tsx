import type { MouseEvent } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOutsideClick } from "./outside.ts";

export interface MenuItem {
  label: string;
  run(): void;
  danger?: boolean;
  disabled?: boolean;
  note?: string;
  checked?: boolean;
}
export interface MenuAt {
  x: number;
  y: number;
  items: (MenuItem | false | "" | undefined)[];
}

export function Menu({ at, onClose }: { at: MenuAt; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (r)
      setPlace({
        left: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)),
        top: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)),
      });
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    return () => before?.focus();
  }, [at.x, at.y]);
  useOutsideClick(box, onClose);
  useEffect(() => {
    addEventListener("blur", onClose);
    return () => removeEventListener("blur", onClose);
  }, [onClose]);
  return createPortal(
    <div
      ref={box}
      className="menu"
      role="menu"
      style={place}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
        const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
        const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
        if (step) {
          e.preventDefault();
          all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
        }
      }}
    >
      {at.items
        .filter((i): i is MenuItem => Boolean(i))
        .map((i) => (
          <button
            key={i.label}
            role={i.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={i.checked}
            className={i.danger ? "danger" : ""}
            disabled={i.disabled}
            onClick={() => {
              onClose();
              i.run();
            }}
          >
            {i.label}
            {i.note && <span className="muted small">{i.note}</span>}
          </button>
        ))}
    </div>,
    document.body,
  );
}
export const below = (e: MouseEvent) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: r.left, y: r.bottom + 4 };
};
