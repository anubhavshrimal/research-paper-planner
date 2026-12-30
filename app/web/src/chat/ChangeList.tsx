import type { Changes } from "../../../model.ts";
import { findQuestion, numberOf } from "../../../questionnaire.ts";

const MAX_FILES = 8;
const MAX_ANSWERS = 6;

export function ChangeList({ changes }: { changes: Changes }) {
  const { files, answers, decisions, suggestions } = changes;
  return (
    <ul>
      {files.slice(0, MAX_FILES).map((f) => (
        <li key={f}>
          <code>{f}</code>
        </li>
      ))}
      {files.length > MAX_FILES && <li className="muted">and {files.length - MAX_FILES} more files</li>}
      {answers.slice(0, MAX_ANSWERS).map((q) => (
        <li key={q}>
          Answer {numberOf(q)} <span className="muted">{findQuestion(q)?.text}</span>
        </li>
      ))}
      {answers.length > MAX_ANSWERS && <li className="muted">and {answers.length - MAX_ANSWERS} more answers</li>}
      {decisions && <li>Recorded decisions</li>}
      {suggestions > 0 && <li>Suggested answers ({suggestions})</li>}
    </ul>
  );
}
