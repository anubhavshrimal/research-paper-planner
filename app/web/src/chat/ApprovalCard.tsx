import type { Approval } from "../../../model.ts";
import { useApp } from "../context.ts";

export function ApprovalCard({ a }: { a: Approval }) {
  const { act } = useApp();
  const answer = (ok: boolean, always = false) => void act("POST", `approvals/${a.id}`, { ok, always });
  return (
    <div className="approval" role="alertdialog" aria-label={a.title}>
      <h4>{a.title}?</h4>
      <pre>{a.detail}</pre>
      <div className="actions">
        <button className="button primary" onClick={() => answer(true)}>
          Allow once
        </button>
        {a.always && (
          <button className="button" onClick={() => answer(true, true)}>
            Always allow {a.always} in this chat
          </button>
        )}
        <button className="button" onClick={() => answer(false)}>
          Do not allow
        </button>
      </div>
    </div>
  );
}
