import type { DragEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { remember, remembered } from "../storage.ts";
import { IconButton } from "../ui/Icon.tsx";
import type { MenuAt } from "../ui/Menu.tsx";
import { below, Menu } from "../ui/Menu.tsx";

export interface Row {
  id: string;
  size: number;
  panes: { id: string; size: number }[];
}
type Side = "left" | "right" | "top" | "bottom";

export const newRow = () => Math.random().toString(36).slice(2, 9);
export const columns = (ids: string[]): Row[] => [{ id: newRow(), size: 1, panes: ids.map((id) => ({ id, size: 1 })) }];
export const without = (rows: Row[], id: string) =>
  rows.map((r) => ({ ...r, panes: r.panes.filter((p) => p.id !== id) })).filter((r) => r.panes.length);
function place(rows: Row[], id: string, next: string, side: Side): Row[] {
  if (id === next) return rows;
  const pane = { id, size: 1 };
  const rest = without(rows, id);
  return rest.flatMap((r): Row[] => {
    const at = r.panes.findIndex((p) => p.id === next);
    if (at < 0) return [r];
    if (side === "top") return [{ id: newRow(), size: r.size, panes: [pane] }, r];
    if (side === "bottom") return [r, { id: newRow(), size: r.size, panes: [pane] }];
    const panes = [...r.panes];
    panes.splice(side === "left" ? at : at + 1, 0, pane);
    return [{ ...r, panes }];
  });
}

export function Divider({
  down,
  onMove,
  label,
}: {
  down?: boolean;
  onMove(pixels: number, total: number): void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const total = () => {
    const a = ref.current?.previousElementSibling?.getBoundingClientRect(),
      b = ref.current?.nextElementSibling?.getBoundingClientRect();
    return a && b ? (down ? a.height + b.height : a.width + b.width) : 1;
  };
  return (
    <div
      ref={ref}
      className={`divide ${down ? "down" : ""}`}
      role="separator"
      aria-orientation={down ? "horizontal" : "vertical"}
      aria-label={label}
      title="Drag to resize"
      tabIndex={0}
      onKeyDown={(e) => {
        const step =
          e.key === (down ? "ArrowDown" : "ArrowRight") ? 24 : e.key === (down ? "ArrowUp" : "ArrowLeft") ? -24 : 0;
        if (step) {
          e.preventDefault();
          onMove(step, total());
        }
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        let last = down ? e.clientY : e.clientX;
        // Frames would take the pointer while it moves over them.
        document.body.classList.add("dragging");
        const move = (m: PointerEvent) => {
          const now = down ? m.clientY : m.clientX;
          onMove(now - last, total());
          last = now;
        };
        const end = () => {
          document.body.classList.remove("dragging");
          el.removeEventListener("pointermove", move);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("lostpointercapture", end, { once: true });
      }}
    />
  );
}

function share<T extends { size: number }>(list: T[], i: number, pixels: number, total: number, least: number): T[] {
  const a = list[i],
    b = list[i + 1];
  if (!a || !b) return list;
  const sum = a.size + b.size;
  const min = Math.min(sum / 2, (least / total) * sum);
  const size = Math.max(min, Math.min(sum - min, a.size + (pixels / total) * sum));
  return list.map((x, k) => (k === i ? { ...x, size } : k === i + 1 ? { ...x, size: sum - size } : x));
}

export function useRows(key: string, start: Row[], known: string[]) {
  const [rows, setRows] = useState(() => remembered(key, start));
  useEffect(() => remember(key, rows), [key, rows]);
  const tidy = (saved: Row[]) => {
    const kept = saved
      .map((r) => ({ ...r, panes: r.panes.filter((p) => known.includes(p.id)) }))
      .filter((r) => r.panes.length);
    return kept.length ? kept : start;
  };
  const change = (next: Row[] | ((rows: Row[]) => Row[])) =>
    setRows((saved) => (typeof next === "function" ? next(tidy(saved)) : next));
  return [tidy(rows), change] as const;
}

export function Panes({
  rows,
  onRows,
  title,
  fixed,
  onHide,
  render,
}: {
  rows: Row[];
  onRows(change: (rows: Row[]) => Row[]): void;
  title(id: string): string;
  fixed: string;
  onHide(id: string): void;
  render(id: string): ReactNode;
}) {
  const [dragged, setDragged] = useState("");
  const [target, setTarget] = useState<{ id: string; side: Side }>();
  const [menu, setMenu] = useState<MenuAt>();
  const sideOf = (e: DragEvent): Side => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height;
    return y < 0.25 ? "top" : y > 0.75 ? "bottom" : x < 0.5 ? "left" : "right";
  };
  const end = () => {
    setDragged("");
    setTarget(undefined);
  };
  const options = (id: string): MenuAt["items"] => {
    const r = rows.findIndex((x) => x.panes.some((p) => p.id === id));
    const row = rows[r];
    if (!row) return [];
    const i = row.panes.findIndex((p) => p.id === id);
    const near = (n: number, side: Side) => () => {
      const next = row.panes[n];
      if (next) onRows((all) => place(all, id, next.id, side));
    };
    const across = (to: number, side: Side) => {
      const other = rows[to]?.panes.at(-1);
      if (other) onRows((all) => place(all, id, other.id, side));
    };
    const other = row.panes.find((p) => p.id !== id);
    return [
      { label: "Move left", disabled: i === 0, run: near(i - 1, "left") },
      { label: "Move right", disabled: i === row.panes.length - 1, run: near(i + 1, "right") },
      {
        label: "Move up",
        disabled: r === 0 && !other,
        run: () => (r > 0 ? across(r - 1, "right") : other && onRows((all) => place(all, id, other.id, "top"))),
      },
      {
        label: "Move down",
        disabled: r === rows.length - 1 && !other,
        run: () =>
          r < rows.length - 1 ? across(r + 1, "right") : other && onRows((all) => place(all, id, other.id, "bottom")),
      },
    ];
  };
  return (
    <div className="panes">
      {rows.map((row, r) => [
        r > 0 && (
          <Divider
            key={`d${row.id}`}
            down
            label="Resize the rows"
            onMove={(px, total) => onRows((all) => share(all, r - 1, px, total, 170))}
          />
        ),
        <div key={row.id} className="prow" style={{ flexGrow: row.size }}>
          {row.panes.map((pane, i) => [
            i > 0 && (
              <Divider
                key={`d${pane.id}`}
                label="Resize the columns"
                onMove={(px, total) =>
                  onRows((all) =>
                    all.map((x, k) => (k === r ? { ...x, panes: share(x.panes, i - 1, px, total, 260) } : x)),
                  )
                }
              />
            ),
            <section
              key={pane.id}
              className={`pane ${dragged === pane.id ? "lifted" : ""}`}
              style={{ flexGrow: pane.size }}
              onDragOver={(e) => {
                if (!dragged) return;
                e.preventDefault();
                const side = sideOf(e);
                if (target?.id !== pane.id || target.side !== side) setTarget({ id: pane.id, side });
              }}
              onDrop={(e) => {
                if (!dragged) return;
                e.preventDefault();
                const side = sideOf(e);
                onRows((all) => place(all, dragged, pane.id, side));
                end();
              }}
            >
              <header
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", title(pane.id));
                  setDragged(pane.id);
                }}
                onDragEnd={end}
                title="Drag to move"
              >
                <b>{title(pane.id)}</b>
                <IconButton
                  name="more"
                  label={`Move ${title(pane.id)}`}
                  onClick={(e) => setMenu({ ...below(e), items: options(pane.id) })}
                />
                {pane.id !== fixed && (
                  <IconButton name="close" label={`Hide ${title(pane.id)}`} onClick={() => onHide(pane.id)} />
                )}
              </header>
              {render(pane.id)}
              {target?.id === pane.id && dragged !== pane.id && <div className={`droparea ${target.side}`} />}
            </section>,
          ])}
        </div>,
      ])}
      {menu && <Menu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
