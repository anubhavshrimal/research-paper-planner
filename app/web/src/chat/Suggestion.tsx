import { useState } from "react";
import type { Proposal, ProposalChoice } from "../../../model.ts";
import { findQuestion, numberOf, withoutHint } from "../../../questionnaire.ts";
import { useEdit } from "../answers.ts";
import { useApp, useName } from "../context.ts";
import type { Picks } from "../drafts.ts";
import { draftsIn, isBeingAnswered, NO_DRAFT, noteKey, refOf } from "../drafts.ts";
import { Icon, IconButton } from "../ui/Icon.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { decide, pickedText, toggle } from "./answering.ts";
import { Unsure } from "./Unsure.tsx";

export function OptionRows({ p, picks, onChange }: { p: Proposal; picks: Picks; onChange(picks: Picks): void }) {
  const name = useName();
  const [editing, setEditing] = useState<number>();
  return (
    <div className="options" role={p.many ? "group" : "radiogroup"}>
      {p.options.map((o, i) => {
        const on = picks.chosen.includes(i);
        const text = picks.edits[i] ?? o.text;
        return (
          <div key={i} className={`option ${on ? "on" : ""}`}>
            <button
              type="button"
              className="pick"
              role={p.many ? "checkbox" : "radio"}
              aria-checked={on}
              onClick={() => onChange(toggle(p, picks, i))}
            >
              <span className={`mark ${p.many ? "box" : ""}`}>{on && <Icon name="check" />}</span>
              <span className="body">
                <span className="from">
                  {name(o.from)}
                  {i === 0 && p.options.length > 1 && !p.many ? " · recommended" : ""}
                  {picks.edits[i] !== undefined ? " · edited by you" : ""}
                </span>
                {editing !== i && <Markdown text={text} />}
              </span>
              {i < 9 && <kbd>{i + 1}</kbd>}
            </button>
            {editing === i ? (
              <div className="editing">
                <textarea
                  aria-label="Your wording"
                  rows={Math.min(10, Math.max(3, Math.ceil(text.length / 80)))}
                  value={text}
                  autoFocus
                  onChange={(e) => {
                    const { [i]: _, ...others } = picks.edits;
                    onChange({
                      ...picks,
                      chosen: p.many ? [...new Set([...picks.chosen, i])] : [i],
                      edits: e.target.value === o.text ? others : { ...others, [i]: e.target.value },
                    });
                  }}
                />
                <button type="button" className="button" onClick={() => setEditing(undefined)}>
                  Done
                </button>
              </div>
            ) : (
              <IconButton name="edit" label="Edit this wording" onClick={() => setEditing(i)} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** `answer` is the text in the answer's field, which can be newer than what is saved. */
export function Suggestion({ p, answer }: { p: Proposal; answer: string }) {
  const { act, follow, drafts, setDraft, state } = useApp();
  const ref = refOf(p);
  const key = noteKey(ref);
  const draft = drafts[key] ?? NO_DRAFT;
  const note = draft.text;
  const picks: Picks = draft.picks?.[ref] ?? { chosen: p.many ? [] : [0], edits: {} };
  const name = useName();
  const chosen = pickedText(p, picks);
  const [firstSeen] = useState(answer);
  // The author has also seen an answer that they typed on this page.
  const isOwn = useEdit(state.project.id, p.questionId)?.text === answer;
  const base = isOwn ? answer : (picks.base ?? firstSeen);
  const change = (next: Picks) =>
    setDraft(key, { picks: { [ref]: { ...next, base: next.chosen.length ? (picks.base ?? answer) : undefined } } });
  const accept = async () => {
    const run = (id: string) => decide(act, p.id, { action: "accept", text: chosen, note, base }, id);
    const result = await draftsIn(state.project.id).send(key, { text: note }, run, ref);
    if (note.trim()) follow(result);
  };
  return (
    <div className="suggestion" inert={isBeingAnswered(drafts, ref)}>
      <p className="small muted">
        {name(p.by)} suggests{p.many ? ". Keep as many as you like" : p.options.length > 1 ? ". Pick one" : ""}
      </p>
      <OptionRows p={p} picks={picks} onChange={change} />
      {p.reason && <p className="small muted">{p.reason}</p>}
      <input
        aria-label="Note for the moderator"
        placeholder="Add a note, and the moderator revises it first"
        value={note}
        onChange={(e) => setDraft(key, { text: e.target.value })}
      />
      <Unsure draft={draft} />
      <div className="actions">
        <button className="button primary" disabled={!chosen} onClick={() => void accept()}>
          {note.trim() ? "Send choice and note" : p.many ? "Use the ticked ones" : "Use this answer"}
        </button>
        <button className="button" onClick={() => void decide(act, p.id, { action: "reject" })}>
          Reject
        </button>
      </div>
    </div>
  );
}

export function SuggestionLine({ p }: { p: Proposal }) {
  const { act } = useApp();
  const question = findQuestion(p.questionId);
  const state = p.status === "open" ? "waiting for you" : p.status === "accepted" ? "accepted" : "not used";
  return (
    <details className={`line ${p.status}`}>
      <summary>
        <Icon name={p.status === "accepted" ? "check" : "list"} />
        <span>
          <b>{numberOf(p.questionId)}</b> {withoutHint(question?.text ?? "")}
        </span>
        <span className="tag">{state}</span>
      </summary>
      <div className="in">
        <Markdown text={p.text} />
        {p.reason && <p className="small muted">{p.reason}</p>}
        {p.status === "rejected" && (
          <button
            className="link small"
            onClick={() => void act("POST", `proposals/${p.id}`, { action: "reopen" } satisfies ProposalChoice)}
          >
            Bring it back
          </button>
        )}
      </div>
    </details>
  );
}
