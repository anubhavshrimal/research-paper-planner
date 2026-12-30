import { useRef, useState } from "react";
import type { HarnessId, ModelChoice, Role, SettingsChange, Thread } from "../../../model.ts";
import { ACCESS_NAMES, accessOf, canTake, EFFORTS } from "../../../model.ts";
import { call } from "../api.ts";
import { useApp } from "../context.ts";
import { Icon, IconButton } from "../ui/Icon.tsx";
import { useOutsideClick } from "../ui/outside.ts";

export function ModelPicker({ role, thread, onClose }: { role: Role; thread: Thread; onClose(): void }) {
  const { start, act, fail, refreshStart } = useApp();
  const { favourites } = start.settings;
  const box = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<HarnessId | "favourites">(role.harness);
  const [search, setSearch] = useState("");
  // The button that opened it also closes it.
  useOutsideClick(box, (target) => {
    if (!target.closest(".model")) onClose();
  });

  const choose = (choice: ModelChoice) =>
    void act("PATCH", `threads/${thread.id}`, { models: { [role.id]: { ...choice, access: role.access } } });
  const toggleFavourite = (key: string) => {
    const change: SettingsChange = { favourite: { key, isOn: !favourites.includes(key) } };
    void call("PATCH", "settings", change).then(refreshStart, fail);
  };
  const installed = start.harnesses.filter((h) => h.path && canTake(h, role));
  const unfit = start.harnesses.filter((h) => h.path && !canTake(h, role)).map((h) => h.name);
  const wanted = search.toLowerCase();
  const rows = installed
    .flatMap((h) =>
      [{ id: "", name: "Default model" }, ...(h.status?.models ?? [])].map((m) => ({
        ...m,
        harness: h.id,
        tool: h.name,
        key: `${h.id}:${m.id}`,
      })),
    )
    .filter((m) => {
      if (wanted) return `${m.name} ${m.id} ${m.tool}`.toLowerCase().includes(wanted);
      return tab === "favourites" ? favourites.includes(m.key) : m.harness === tab;
    });

  return (
    <div
      className="picker"
      ref={box}
      role="dialog"
      aria-label={`Model for ${role.name}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="seg">
        <button type="button" aria-pressed={tab === "favourites"} onClick={() => setTab("favourites")}>
          Favourites
        </button>
        {installed.map((h) => (
          <button type="button" key={h.id} aria-pressed={tab === h.id} onClick={() => setTab(h.id)}>
            {h.name}
          </button>
        ))}
      </div>
      <input
        aria-label="Search models"
        placeholder="Search models"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoFocus
      />
      <ul>
        {rows.map((m) => {
          const isChosen = m.harness === role.harness && m.id === role.model;
          const isFavourite = favourites.includes(m.key);
          const pick = () => {
            choose({ harness: m.harness, model: m.id, effort: role.effort });
            onClose();
          };
          return (
            <li key={m.key} className={isChosen ? "on" : ""}>
              <button type="button" aria-pressed={isChosen} onClick={pick}>
                {m.name} <span className="muted small">{m.tool}</span>
                {isChosen && <Icon name="check" />}
              </button>
              <IconButton
                name="star"
                fill={isFavourite}
                label={isFavourite ? `Remove ${m.name} from favourites` : `Add ${m.name} to favourites`}
                onClick={() => toggleFavourite(m.key)}
              />
            </li>
          );
        })}
        {!rows.length && (
          <li className="muted small none">
            {tab === "favourites" && !search ? "Star a model to see it here." : "No model matches."}
          </li>
        )}
      </ul>
      {unfit.length > 0 && (
        <p className="muted small none">
          Not listed: {unfit.join(" and ")}. {unfit.length > 1 ? "They do" : "It does"} not offer{" "}
          {ACCESS_NAMES[accessOf(role)]}.
        </p>
      )}
      <footer>
        <label>
          Effort{" "}
          <select
            value={role.effort}
            onChange={(e) => choose({ harness: role.harness, model: role.model, effort: e.target.value })}
          >
            <option value="">Default</option>
            {EFFORTS.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <span className="muted small">For {role.name}, in this conversation</span>
      </footer>
    </div>
  );
}
