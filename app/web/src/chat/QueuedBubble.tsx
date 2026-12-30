import type { Queued, Role, Thread } from "../../../model.ts";
import { useApp } from "../context.ts";
import { boxKey, draftsIn } from "../drafts.ts";
import { IconButton } from "../ui/Icon.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { Quotes } from "./Quotes.tsx";

export function QueuedBubble({ q, thread, role, isBusy }: { q: Queued; thread: Thread; role: Role; isBusy: boolean }) {
  const { act, state } = useApp();
  const path = `threads/${thread.id}/queue/${role.id}/${q.id}`;
  const edit = async () => {
    const key = boxKey(thread.id, role.id);
    const taken = { text: q.text, added: q.added?.ids, quotes: q.quotes, about: "" };
    await draftsIn(state.project.id).take(key, taken, "queue", (id) => act("DELETE", path, undefined, id));
  };
  const isOwnText = q.text === q.shown;
  const status = q.failed
    ? "The reviews did not finish"
    : q.after
      ? "Waits for the reviewers"
      : isBusy
        ? "Queued"
        : "Held";
  return (
    <div className="queued">
      <Quotes quotes={q.quotes} />
      <Markdown text={q.shown} />
      <div className="acts on">
        <span>{status}</span>
        {q.failed && (
          <button className="link" onClick={() => void act("POST", path, {})}>
            Run the reviews again
          </button>
        )}
        {!q.after && !q.failed && (
          <IconButton
            name="send"
            label={isBusy ? "Stop the reply and send this now" : "Send now"}
            onClick={() => void act("POST", path, {})}
          />
        )}
        {isOwnText && <IconButton name="edit" label="Edit in the message box" onClick={() => void edit()} />}
        <IconButton name="close" label="Remove from the queue" onClick={() => void act("DELETE", path)} />
      </div>
    </div>
  );
}
