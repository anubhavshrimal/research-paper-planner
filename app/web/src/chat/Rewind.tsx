import { useEffect, useState } from "react";
import type { Message, RewindPreview, Role, Thread } from "../../../model.ts";
import { focusBox, useApp } from "../context.ts";
import { boxKey, draftsIn } from "../drafts.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { ChangeList } from "./ChangeList.tsx";

const NOTHING_YET: Partial<RewindPreview> = {};

export function Rewind({ m, thread, role, onClose }: { m: Message; thread: Thread; role: Role; onClose(): void }) {
  const { act, state } = useApp();
  const [preview, setPreview] = useState<RewindPreview | "failed">();
  const [isAskedAgain, setAskedAgain] = useState(false);
  const path = `threads/${thread.id}/rewind/${role.id}/${m.turn}`;
  useEffect(() => {
    void act<RewindPreview>("GET", path).then((found) => setPreview(found ?? "failed"));
  }, [act, path]);
  const { changes, later = 0, seen, message } = preview && preview !== "failed" ? preview : NOTHING_YET;

  const goBack = async (files: boolean) => {
    if (!message) return;
    const key = boxKey(thread.id, role.id);
    const move = async (id: string) => {
      const answer = await act<{ other?: RewindPreview }>("POST", path, { files, seen }, id);
      if (!answer?.other) return answer;
      setPreview(answer.other);
      setAskedAgain(true);
    };
    const isBack = await draftsIn(state.project.id).take(key, { ...message, about: "" }, "chat", move);
    if (!isBack) return;
    onClose();
    focusBox(key);
  };

  const hasChanges = Boolean(
    changes && (changes.files.length || changes.answers.length || changes.decisions || changes.suggestions),
  );
  return (
    <Dialog title="Edit from here?" onClose={onClose}>
      {isAskedAgain && (
        <p role="alert">
          <b>Something changed while this was open.</b> Look again before you go back.
        </p>
      )}
      <p className="muted">
        The chat goes back to before this message, and the text returns to the message box.
        {role.kind === "moderator" && " The teammates it asked after this go back too."}
        {later === 1 && " The later message in this chat goes too."}
        {later > 1 && ` The ${later} later messages in this chat go too.`}
      </p>
      {!preview && <p className="muted">Checking what changed…</p>}
      {preview === "failed" && <p className="muted">The app could not check what changed. Close this and try again.</p>}
      {changes === null && (
        <p className="muted">
          There is no saved copy of the files from before this message, so only the chat can go back.
        </p>
      )}
      {changes && !hasChanges && <p className="muted">No files or answers have changed since then.</p>}
      {changes && hasChanges && (
        <div className="changes">
          <p>
            "Restore files and answers too" also undoes everything that changed since then, in any chat, and your own
            edits:
          </p>
          <ChangeList changes={changes} />
        </div>
      )}
      <div className="actions end">
        <button className="button" onClick={onClose}>
          Cancel
        </button>
        {hasChanges && (
          <button className="button danger" onClick={() => void goBack(true)}>
            Restore files and answers too
          </button>
        )}
        <button className="button primary" disabled={!seen} onClick={() => void goBack(false)}>
          {hasChanges ? "Go back and keep changes" : "Go back"}
        </button>
      </div>
    </Dialog>
  );
}
