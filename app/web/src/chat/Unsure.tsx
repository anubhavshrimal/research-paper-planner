import type { Draft } from "../drafts.ts";

export function Unsure({ draft }: { draft: Draft }) {
  const moves = Object.entries(draft.sending ?? {}).filter(([, move]) => move.isUnsure);
  if (!moves.length) return null;
  return (
    <div className="suggestion" role="status">
      <p className="small muted">
        It is not clear whether the app has this. The page keeps asking, and puts it back if the app does not have it.
      </p>
      {moves.map(([id, { message }]) => (
        <p key={id} className="pre">
          {message.text || message.quotes?.map((q) => q.comment || q.text).join("\n") || "Your choice"}
        </p>
      ))}
    </div>
  );
}
