import { useState } from "react";
import type { HarnessId, Role, Settings, SettingsChange } from "../../../model.ts";
import { canTake, EFFORTS } from "../../../model.ts";
import { CheckAgain, troubleWith } from "../agents.tsx";
import { call } from "../api.ts";
import { useApp } from "../context.ts";
import { useReplacement } from "../replacement.ts";
import { Icon } from "../ui/Icon.tsx";
import { OtherVersion } from "../ui/OtherVersion.tsx";

const describe = (team: Role[]) =>
  team
    .map(({ name, harness, model, effort, instructions }) =>
      [`${name}: ${[harness, model, effort].filter(Boolean).join(", ")}`, instructions].filter(Boolean).join("\n"),
    )
    .join("\n");

export function Team() {
  const { start, checks, fail, refreshStart } = useApp();
  const {
    text,
    isEdited,
    other,
    change: setText,
    discard,
    save,
  } = useReplacement("team", JSON.stringify(start.settings.team), async (roles, base) => {
    const change: SettingsChange = { team: { roles: JSON.parse(roles), base: JSON.parse(base) } };
    try {
      const result = await call<Settings & { other?: Role[] }>("PATCH", "settings", change);
      if (result.other) return { other: JSON.stringify(result.other) };
      await refreshStart();
      return { saved: JSON.stringify(result.team) };
    } catch (error) {
      fail(error);
    }
  });
  const team = JSON.parse(text) as Role[];
  const [isSaved, setSaved] = useState(false);
  const edit = (next: Role[]) => {
    setSaved(false);
    setText(JSON.stringify(next));
  };
  const change = (id: string, patch: Partial<Role>) => edit(team.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = (kind: "advisor" | "reviewer") => {
    const numbers = team.filter((r) => r.kind === kind).map((r) => Number(r.id.split("-")[1]));
    const n = Math.max(0, ...numbers) + 1;
    const like = team.filter((r) => r.kind === kind).at(-1);
    const role: Role = {
      id: `${kind}-${n}`,
      kind,
      name: `${kind === "advisor" ? "Advisor" : "Reviewer"} ${n}`,
      harness: like?.harness ?? "claude",
      model: "",
      effort: "",
      instructions: "",
    };
    const at = team.findLastIndex((r) => r.kind === kind) + 1;
    edit([...team.slice(0, at), role, ...team.slice(at)]);
  };
  const saveTeam = async () => {
    // As the app keeps them, so that the page knows its own save again.
    const tidy = JSON.stringify(team.map((r) => ({ ...r, name: r.name.trim(), model: r.model.trim() })));
    if (tidy !== text) setText(tidy);
    const result = await save(tidy);
    if (result && result.other === undefined) setSaved(true);
  };
  const takeOther = () => {
    discard();
    void refreshStart();
  };
  return (
    <div className="column">
      <header className="head">
        <div>
          <h1>Team</h1>
          <p className="muted">
            Choose who does what. All your papers use this team. You can change the model for one conversation in its
            message box. Each role lists only the agents that can keep to its permission.
          </p>
        </div>
        {isEdited && !other && (
          <button className="button" onClick={discard}>
            Discard
          </button>
        )}
        <button className="button primary" disabled={Boolean(other)} onClick={() => void saveTeam()}>
          {isSaved && !isEdited ? "Saved" : "Save"}
        </button>
      </header>
      {other && (
        <OtherVersion what="team" onKeepMine={() => void saveTeam()} onTakeOther={takeOther}>
          {describe(JSON.parse(other))}
        </OtherVersion>
      )}
      <div className="roles">
        {team.map((r) => {
          const agent = start.harnesses.find((h) => h.id === r.harness);
          const trouble = troubleWith(agent);
          const removable =
            (r.kind === "advisor" || r.kind === "reviewer") && team.filter((x) => x.kind === r.kind).length > 1;
          return (
            <section key={r.id} className="card role">
              <div className="row">
                <input
                  className="name"
                  aria-label="Name"
                  value={r.name}
                  onChange={(e) => change(r.id, { name: e.target.value })}
                />
                <select
                  aria-label={`Harness for ${r.name}`}
                  value={r.harness}
                  onChange={(e) => change(r.id, { harness: e.target.value as HarnessId, model: "" })}
                >
                  {start.harnesses
                    .filter((h) => canTake(h, r))
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                        {h.path ? "" : " (not installed)"}
                      </option>
                    ))}
                </select>
                <input
                  aria-label={`Model for ${r.name}`}
                  list={`models-${r.harness}`}
                  placeholder="Default model"
                  value={r.model}
                  onChange={(e) => change(r.id, { model: e.target.value })}
                />
                <select
                  aria-label={`Effort for ${r.name}`}
                  value={r.effort}
                  onChange={(e) => change(r.id, { effort: e.target.value })}
                >
                  <option value="">Default effort</option>
                  {EFFORTS.map((e) => (
                    <option key={e}>{e}</option>
                  ))}
                </select>
                {removable && (
                  <button
                    className="quiet"
                    aria-label={`Remove ${r.name}`}
                    title="Remove"
                    onClick={() => edit(team.filter((x) => x.id !== r.id))}
                  >
                    <Icon name="trash" />
                  </button>
                )}
              </div>
              {trouble && (
                <p className="small badtext">
                  {trouble} <CheckAgain {...checks} />
                </p>
              )}
              <details open={Boolean(r.instructions)}>
                <summary className="small">Your instructions for {r.name}</summary>
                <textarea
                  aria-label={`Instructions for ${r.name}`}
                  rows={4}
                  placeholder="Added after the built-in instructions. For example: You are an expert in causal inference. Be blunt."
                  value={r.instructions}
                  onChange={(e) => change(r.id, { instructions: e.target.value })}
                />
              </details>
            </section>
          );
        })}
      </div>
      {start.harnesses.map((h) => (
        <datalist key={h.id} id={`models-${h.id}`}>
          {h.status?.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </datalist>
      ))}
      <div className="actions">
        <button className="button" onClick={() => add("advisor")}>
          <Icon name="plus" /> Add an advisor
        </button>
        <button className="button" onClick={() => add("reviewer")}>
          <Icon name="plus" /> Add a reviewer
        </button>
      </div>
    </div>
  );
}
