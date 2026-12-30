import type { Decision, Question } from "../../../model.ts";
import { openProposals } from "../../../model.ts";
import { letterOf, numberOf, PARTS, QUESTIONS, withoutHint } from "../../../questionnaire.ts";
import { useApp } from "../context.ts";
import { Icon } from "../ui/Icon.tsx";

const MAX_DECISIONS = 8;

export function QuestionList() {
  const { state, threadId, go } = useApp();
  const { answers, decisions } = state.project;
  const answered = QUESTIONS.filter((q) => answers[q.id]?.text.trim()).length;
  const savedAt = (q: Question) => answers[q.id]?.at ?? "";
  const savedHere = QUESTIONS.filter((q) => answers[q.id]?.threadId === threadId).sort((a, b) =>
    savedAt(b).localeCompare(savedAt(a)),
  );
  return (
    <div className="qlist">
      <h3>
        Questions{" "}
        <span className="count">
          {answered} of {QUESTIONS.length}
        </span>
      </h3>
      <div className="meter" role="img" aria-label={`${answered} of ${QUESTIONS.length} answered`}>
        <i style={{ width: `${(answered / QUESTIONS.length) * 100}%` }} />
      </div>
      {savedHere.length > 0 && (
        <section>
          <h4>Saved from this conversation</h4>
          {savedHere.map((q) => (
            <SavedAnswer key={q.id} q={q} />
          ))}
        </section>
      )}
      {decisions.length > 0 && (
        <section>
          <h4>Decisions</h4>
          <ul className="decisions">
            {decisions.slice(-MAX_DECISIONS).map((d) => (
              <DecisionLine key={d.at} d={d} />
            ))}
          </ul>
        </section>
      )}
      {PARTS.flatMap((p) => p.groups).map((g) => (
        <section key={g.title}>
          <h4>
            {letterOf(g.title)}. {g.title}
          </h4>
          {g.questions.map((q) => (
            <QuestionRow key={q.id} q={q} />
          ))}
        </section>
      ))}
      <button className="link" onClick={() => go("questions")}>
        Edit the answers
      </button>
    </div>
  );
}

function SavedAnswer({ q }: { q: Question }) {
  const answer = useApp().state.project.answers[q.id];
  return (
    <div className="saved">
      <p>
        <span className="n">{numberOf(q.id)}</span>
        <b>{withoutHint(q.text)}</b>
      </p>
      <p className="pre">{answer?.text}</p>
      {answer?.before && (
        <details className="small">
          <summary className="muted">Previous wording</summary>
          <p className="pre muted">{answer.before}</p>
        </details>
      )}
    </div>
  );
}

function DecisionLine({ d }: { d: Decision }) {
  const { act } = useApp();
  const remove = () => {
    if (confirm(`Remove this decision?\n\n${d.text}`)) void act("DELETE", `decisions/${encodeURIComponent(d.at)}`);
  };
  return (
    <li title={[d.reason, d.rejected && `Rejected: ${d.rejected}`].filter(Boolean).join("\n")}>
      {d.text}{" "}
      <button className="link small" onClick={remove}>
        Remove
      </button>
    </li>
  );
}

function QuestionRow({ q }: { q: Question }) {
  const { project } = useApp().state;
  const text = project.answers[q.id]?.text.trim();
  const isWaiting = openProposals(project, q.id).length > 0;
  return (
    <details className="qrow">
      <summary>
        <span className="n">{numberOf(q.id)}</span>
        <span className="grow">{withoutHint(q.text)}</span>
        {isWaiting ? (
          <span className="tag">waiting</span>
        ) : (
          text && (
            <span className="ok" title="Answered">
              <Icon name="check" />
            </span>
          )
        )}
      </summary>
      {text ? <p className="pre">{text}</p> : <p className="muted">Not answered yet.</p>}
    </details>
  );
}
