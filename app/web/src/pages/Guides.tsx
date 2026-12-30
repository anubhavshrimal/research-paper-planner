import { useEffect, useState } from "react";
import type { GuideInfo, Rules, SettingsChange } from "../../../model.ts";
import { venueName } from "../../../questionnaire.ts";
import { call } from "../api.ts";
import { useApp } from "../context.ts";
import { useReplacement } from "../replacement.ts";
import { Markdown } from "../ui/Markdown.tsx";
import { OtherVersion } from "../ui/OtherVersion.tsx";

type Level = "every" | "venue" | "paper";
const LEVELS: Level[] = ["every", "venue", "paper"];
const EXAMPLES: Record<Level, string> = {
  every: "For example: Use British spelling. Never write “novel”.",
  venue: "For example: At most 200 words.",
  paper: "For example: Always write the method's name in capitals.",
};

export function Guides() {
  const { start, state, act, fail, refresh, refreshStart } = useApp();
  const { project } = state;
  const { settings } = start;
  const venue = venueName(project.venue);
  const [id, setId] = useState("general");
  const [level, setLevel] = useState<Level>("every");
  const [guides, setGuides] = useState<GuideInfo[]>([]);
  useEffect(() => {
    void act<GuideInfo[]>("GET", "guides").then((found) => found && setGuides(found));
  }, [act, project.venue]);
  const guide = guides.find((g) => g.id === id);
  const levels: Record<Level, { name: string; rules: Rules }> = {
    every: { name: "Every paper", rules: settings.rules.every },
    venue: { name: `${venue} papers`, rules: settings.rules.venues[project.venue] ?? {} },
    paper: { name: "This paper", rules: project.rules },
  };
  const reload = () => (level === "paper" ? refresh() : refreshStart());
  const send = (value: string, base: string) => {
    const rule = { guide: id, text: value, base };
    if (level === "paper") return act<{ other?: string }>("PATCH", "", { rule });
    const change: SettingsChange = { rule: level === "venue" ? { ...rule, venue: project.venue } : rule };
    return call<{ other?: string }>("PATCH", "settings", change).catch((error: unknown) => {
      fail(error);
      return undefined;
    });
  };
  const { text, isEdited, other, change, discard, save } = useReplacement(
    `rule/${id}/${level}/${project.venue}`,
    levels[level].rules[id] ?? "",
    async (value, base) => {
      const result = await send(value, base);
      if (result && result.other === undefined) await reload();
      return result && { other: result.other };
    },
  );
  const takeOther = () => {
    discard();
    void reload();
  };
  const levelsWithRules = (guideId: string) => LEVELS.filter((l) => levels[l].rules[guideId]?.trim());
  const reset = () => {
    if (confirm(`Remove your rules for ${guide?.title} at "${levels[level].name}"?`)) void save("");
  };
  if (!guide) return null;
  return (
    <div className="column wide">
      <header className="head">
        <div>
          <h1>Guides</h1>
          <p className="muted">
            How the team writes. Add your own rules on top of the built-in guides. Where two rules clash, the more
            specific one wins.
          </p>
        </div>
      </header>
      <div className="guides">
        <nav>
          {guides.map((g) => (
            <button key={g.id} aria-current={g.id === id ? "page" : undefined} onClick={() => setId(g.id)}>
              {g.title}
              {levelsWithRules(g.id).length > 0 && <span className="count">{levelsWithRules(g.id).length}</span>}
            </button>
          ))}
        </nav>
        <section>
          <h2>{guide.title}</h2>
          <div className="seg" role="group" aria-label="Where the rule applies">
            {LEVELS.map((l) => (
              <button key={l} aria-pressed={l === level} onClick={() => setLevel(l)}>
                {levels[l].name}
                {levels[l].rules[id]?.trim() ? " •" : ""}
              </button>
            ))}
          </div>
          <textarea
            aria-label={`Your rules: ${guide.title}, ${levels[level].name}`}
            rows={6}
            value={text}
            placeholder={EXAMPLES[level]}
            onChange={(e) => change(e.target.value)}
          />
          {other !== undefined && (
            <OtherVersion what="rule" onKeepMine={() => void save()} onTakeOther={takeOther}>
              {other || "(empty)"}
            </OtherVersion>
          )}
          <div className="actions">
            <button
              className="button primary"
              disabled={!isEdited || other !== undefined}
              onClick={() => void save(text.trim() && text)}
            >
              Save
            </button>
            {isEdited && other === undefined && (
              <button className="button" onClick={discard}>
                Discard
              </button>
            )}
            {text && !isEdited && (
              <button className="button" onClick={reset}>
                Reset this level
              </button>
            )}
          </div>
          <h3>What the writer gets for this paper</h3>
          <div className="levels">
            {levelsWithRules(id)
              .reverse()
              .map((l) => (
                <div key={l}>
                  <span className={`lv ${l}`}>{levels[l].name}</span>
                  <p className="pre">{levels[l].rules[id]}</p>
                </div>
              ))}
            <details open={!levelsWithRules(id).length}>
              <summary>
                <span className="lv">Built in</span>
              </summary>
              <Markdown text={guide.builtIn} />
            </details>
          </div>
        </section>
      </div>
    </div>
  );
}
