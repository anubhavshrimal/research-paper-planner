import { useState } from "react";
import type { LostChanges, Thread } from "../../../model.ts";
import { useApp } from "../context.ts";
import { draftsIn } from "../drafts.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { ChangeList } from "./ChangeList.tsx";

export function Undo({ thread }: { thread: Thread }) {
  const { act, state } = useApp();
  const [problem, setProblem] = useState<LostChanges | "failed">();
  const undo = async (choice: { files?: boolean; discard?: string }) => {
    const result = await act<{ lost?: LostChanges }>("POST", `threads/${thread.id}/undo`, choice);
    setProblem(result ? result.lost : "failed");
    if (result && !result.lost) draftsIn(state.project.id).afterUndo(thread.id);
  };
  const isChatBack = thread.canUndo === "files";
  const lost = problem === "failed" ? undefined : problem;
  return (
    <div className="undo">
      <span>
        {isChatBack
          ? "The chat is back. The files and answers are as you left them."
          : "You went back to an earlier message."}
      </span>
      <button className="button" onClick={() => void undo({})}>
        {isChatBack ? "Undo the files too" : "Undo"}
      </button>
      {problem && (
        <Dialog
          title={lost ? "Discard your later changes?" : "Undo did not work"}
          onClose={() => setProblem(undefined)}
        >
          {lost ? (
            <div className="changes">
              <p>These changed after you went back. Undoing everything would discard them:</p>
              <ChangeList changes={lost} />
            </div>
          ) : (
            <p className="muted">
              {isChatBack ? "You can try again." : "You can try again, or bring back the chat and leave the files."}
            </p>
          )}
          <div className="actions end">
            <button className="button" onClick={() => setProblem(undefined)}>
              Cancel
            </button>
            {lost && (
              <button className="button danger" onClick={() => void undo({ discard: lost.state })}>
                Discard these and undo
              </button>
            )}
            {!isChatBack && (
              <button className="button primary" onClick={() => void undo({ files: false })}>
                Bring back the chat only
              </button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
