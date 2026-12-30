import type { Proposal, ProposalChoice } from "../../../model.ts";
import { findQuestion, numberOf, withoutHint } from "../../../questionnaire.ts";
import { useApp } from "../context.ts";
import type { Picks } from "../drafts.ts";
import { IconButton } from "../ui/Icon.tsx";
import { OptionRows } from "./Suggestion.tsx";

interface SuggestionCardProps {
  all: Proposal[];
  index: number;
  isFolded: boolean;
  isSending: boolean;
  picks: Picks;
  onIndex(index: number): void;
  onFold(): void;
  onPick(picks: Picks): void;
}

export function SuggestionCard({
  all,
  index,
  isFolded,
  isSending,
  picks,
  onIndex,
  onFold,
  onPick,
}: SuggestionCardProps) {
  const { act, state } = useApp();
  const p = all[index];
  if (!p) return null;
  const answer = state.project.answers[p.questionId]?.text.trim();
  return (
    <section className="ask-card" aria-label="Suggested answers" inert={isSending}>
      <header>
        <b>
          <span className="n">{numberOf(p.questionId)}</span>
          {isFolded
            ? `${all.length} suggested ${all.length === 1 ? "answer" : "answers"}`
            : withoutHint(findQuestion(p.questionId)?.text ?? "")}
        </b>
        {all.length > 1 && !isFolded && (
          <span className="pager">
            <IconButton
              name="back"
              label="Previous question"
              disabled={index === 0}
              onClick={() => onIndex(index - 1)}
            />
            <span className="count">
              {index + 1}/{all.length}
            </span>
            <span className="flip">
              <IconButton
                name="back"
                label="Next question"
                disabled={index === all.length - 1}
                onClick={() => onIndex(index + 1)}
              />
            </span>
          </span>
        )}
        <IconButton name={isFolded ? "up" : "down"} label={isFolded ? "Show the options" : "Fold"} onClick={onFold} />
        {!isFolded && (
          <button
            type="button"
            className="button small"
            onClick={() => void act("POST", `proposals/${p.id}`, { action: "reject" } satisfies ProposalChoice)}
          >
            Reject
          </button>
        )}
      </header>
      {!isFolded && (
        <div className="inner">
          {p.many && <p className="small muted">Keep as many as you like.</p>}
          <OptionRows key={p.id} p={p} picks={picks} onChange={onPick} />
          {p.reason && <p className="small muted">{p.reason}</p>}
          {answer && (
            <details className="small">
              <summary className="muted">Your current answer</summary>
              <p className="pre">{answer}</p>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
