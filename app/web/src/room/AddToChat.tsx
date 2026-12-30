import type { ChatState, Thread } from "../../../model.ts";
import { focusBox, useApp } from "../context.ts";
import { boxKey } from "../drafts.ts";

export function AddToChat({ thread, chats }: { thread: Thread; chats: ChatState[] }) {
  const { drafts, setDraft, go, setRole, threadId } = useApp();
  const parent = thread.parentId ?? "";
  const key = boxKey(parent, "moderator");
  const chat = chats.find((c) => c.roleId === "moderator");
  const added = drafts[key]?.added ?? [];
  const ready = chat && chat.messages.length > chat.inherited && !chat.busy;
  const isAdded = added.includes(thread.id);
  const addIt = () => {
    setDraft(key, { added: [...added, thread.id] });
    setRole(parent, "moderator");
    if (threadId !== parent) go("room", parent);
    focusBox(key);
  };
  return (
    <button
      className="button small"
      disabled={!ready || isAdded}
      title={ready ? "The moderator reads this chat with your next message" : "There is nothing to add yet"}
      onClick={addIt}
    >
      {isAdded ? "Added" : "Add to chat"}
    </button>
  );
}
