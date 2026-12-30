import { useState } from "react";
import type { Part, Question } from "../../../model.ts";
import { openProposals } from "../../../model.ts";
import { findQuestion, letterOf, numberOf, PARTS, QUESTIONS } from "../../../questionnaire.ts";
import { changeAnswer, keepMine, saveAnswer, takeOther, useEdit } from "../answers.ts";
import { Suggestion } from "../chat/Suggestion.tsx";
import { TaskButton } from "../chat/TaskButton.tsx";
import { useApp } from "../context.ts";
import { Icon, IconButton } from "../ui/Icon.tsx";
import { Html } from "../ui/Markdown.tsx";
import { OtherVersion } from "../ui/OtherVersion.tsx";

const TABS = ["Idea", "Sections", "Final checks"];
const LINE_LENGTH = 90;
const questionsIn = (part: Part) => part.groups.flatMap((g) => g.questions);

export function Questions() {
  const { state, main, go } = useApp();
  const { project } = state;
  const hasNoNotes = main.empty && !state.files.some((f) => f.path.startsWith("library/"));
  const [index, setIndex] = useState(0);
  const [guideId, setGuideId] = useState("");
  const guide = findQuestion(guideId);
  const part = PARTS[index] as Part;
  const hasAnswer = (q: Question) => Boolean(project.answers[q.id]?.text.trim());
  const isWaiting = (q: Question) => openProposals(project, q.id).length > 0;
  const waiting = QUESTIONS.filter(isWaiting);
  const jumpTo = (q: Question) => {
    setIndex(PARTS.findIndex((p) => questionsIn(p).includes(q)));
    setTimeout(
      () => document.getElementById(q.id)?.closest(".question")?.scrollIntoView({ block: "start", behavior: "smooth" }),
      60,
    );
  };
  return (
    <div className={`withguide ${guide ? "open" : ""}`}>
      <div className="column">
        <header className="head">
          <div>
            <h1>Questions</h1>
            <p className="muted">
              Answers save as you type. The whole team works from them. Based on{" "}
              <a
                href="https://medium.com/@black_51980/writing-a-good-scientific-paper-c0f8af480c91"
                target="_blank"
                rel="noreferrer"
              >
                Michael Black's writing guide
              </a>
              .
            </p>
          </div>
          <a className="button" href={`/api/projects/${project.id}/export`} download>
            Export
          </a>
        </header>
        {hasNoNotes && (
          <p className="hint">
            Next: add your notes in{" "}
            <button className="link" onClick={() => go("files")}>
              Files
            </button>
            , then ask the moderator to read them.
          </p>
        )}
        {waiting.length > 0 && (
          <p className="hint">
            Suggestions wait at{" "}
            {waiting.map((q, i) => (
              <span key={q.id}>
                {i > 0 && ", "}
                <button className="link" onClick={() => jumpTo(q)}>
                  {numberOf(q.id)}
                </button>
              </span>
            ))}
            .
          </p>
        )}
        <div className="tabs" role="tablist">
          {PARTS.map((p, i) => (
            <button key={p.id} role="tab" aria-selected={i === index} onClick={() => setIndex(i)}>
              {TABS[i]}{" "}
              <span className="count">
                {questionsIn(p).filter(hasAnswer).length}/{questionsIn(p).length}
              </span>
            </button>
          ))}
        </div>
        <div key={part.id}>
          {index === 1 && (
            <DraftTheRest
              open={part.groups
                .slice(1)
                .flatMap((g) => g.questions)
                .filter((q) => !hasAnswer(q) && !isWaiting(q))}
            />
          )}
          {index === 2 && (
            <div className="taskline">
              <p>
                Write what you expect first. Then fresh reviewers judge the paper without seeing your answers, and the
                moderator compares the two.
              </p>
              <TaskButton label="Compare with a fresh review" primary task="judge" />
            </div>
          )}
          {part.groups.map((g) => (
            <section key={g.title}>
              <div className="ghead">
                <h2>
                  {letterOf(g.title)}. {g.title}
                </h2>
                <TaskButton
                  label="Start a task"
                  task={g.questions.some((q) => q.id === "q2_1") ? "titles" : "answers"}
                  questions={g.questions.map((q) => q.id)}
                />
              </div>
              {g.questions.map((q) => (
                <Answer
                  key={q.id}
                  q={q}
                  saved={project.answers[q.id]?.text ?? ""}
                  isGuided={guideId === q.id}
                  onGuide={() => setGuideId(guideId === q.id ? "" : q.id)}
                  onFocus={() => {
                    if (guide) setGuideId(q.id);
                  }}
                />
              ))}
            </section>
          ))}
        </div>
      </div>
      {guide && (
        <aside className="guidepanel">
          <header>
            <b>
              <span className="n">{numberOf(guide.id)}</span>Guidance
            </b>
            <IconButton name="close" label="Close guidance" onClick={() => setGuideId("")} />
          </header>
          <div className="body">
            <p className="muted">{guide.text}</p>
            <Html html={guide.guide} />
          </div>
        </aside>
      )}
    </div>
  );
}

function DraftTheRest({ open }: { open: Question[] }) {
  return (
    <div className="taskline">
      <p>
        Most of these follow from your Idea answers. The moderator can draft the{" "}
        {open.length ? `${open.length} open ones` : "answers"}, and the advisors check them.
      </p>
      {open.length > 0 && (
        <TaskButton label="Draft these answers" primary task="answers" questions={open.map((q) => q.id)} />
      )}
    </div>
  );
}

function useAnswer(q: Question, saved: string) {
  const { project } = useApp().state;
  const edit = useEdit(project.id, q.id);
  const isNewest = edit && (!edit.savedAt || edit.savedAt > project.updatedAt);
  const text = isNewest ? edit.text : saved;
  return {
    text,
    status: edit?.status ?? "",
    other: edit?.other,
    change: (value: string) => changeAnswer(project.id, q.id, value, text),
    saveNow: () => saveAnswer(project.id, q.id),
    keepMine: () => keepMine(project.id, q.id),
    takeOther: () => takeOther(project.id, q.id),
  };
}

function Answer({
  q,
  saved,
  isGuided,
  onGuide,
  onFocus,
}: {
  q: Question;
  saved: string;
  isGuided: boolean;
  onGuide(): void;
  onFocus(): void;
}) {
  const { project } = useApp().state;
  const { text, status, other, change, saveNow, ...choose } = useAnswer(q, saved);
  const lines = Math.ceil(text.length / LINE_LENGTH) + text.split("\n").length - 1;
  return (
    <div className="question">
      <div className="qtop">
        <label htmlFor={q.id}>
          <span className="n">{numberOf(q.id)}</span>
          {q.text}
        </label>
        <button
          className={`ib ${isGuided ? "on" : ""}`}
          aria-label={`Guidance for ${numberOf(q.id)}`}
          title="Guidance"
          aria-pressed={isGuided}
          onClick={onGuide}
        >
          <Icon name="info" />
        </button>
      </div>
      <textarea
        id={q.id}
        rows={Math.min(16, Math.max(3, lines))}
        value={text}
        onFocus={onFocus}
        onChange={(e) => change(e.target.value)}
        onBlur={saveNow}
      />
      {other !== undefined && (
        <OtherVersion what="answer" onKeepMine={choose.keepMine} onTakeOther={choose.takeOther}>
          {other || "(empty)"}
        </OtherVersion>
      )}
      <div className="bar">
        <TaskButton label="Discuss with the team" task="discuss" questions={[q.id]} />
        <span className="grow" />
        <span className={`small ${status === "Not saved" ? "badtext" : "muted"}`} aria-live="polite">
          {status}
        </span>
      </div>
      {openProposals(project, q.id).map((p) => (
        <Suggestion key={p.id} p={p} answer={text} />
      ))}
    </div>
  );
}
