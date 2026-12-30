import { useState } from "react";
import type { DraftTask, Thread } from "../../../model.ts";
import { hasPaper, NO_PAPER } from "../../../model.ts";
import { findQuestion, numberOf, withoutHint } from "../../../questionnaire.ts";
import { useApp } from "../context.ts";
import { boxKey } from "../drafts.ts";
import { Icon } from "../ui/Icon.tsx";
import type { MenuAt } from "../ui/Menu.tsx";
import { below, Menu } from "../ui/Menu.tsx";

type Place = "here" | "side" | "new";
const MAX_OTHERS = 6;

const isSameTask = (a: DraftTask | undefined, b: DraftTask) =>
  a?.id === b.id && a.questions.join() === b.questions.join();

function usePrepareTask() {
  const { start, state, drafts, setDraft, act, follow, fail } = useApp();
  return async (task: DraftTask, place: Place, threadId: string) => {
    const info = start.tasks.find((t) => t.id === task.id);
    if (info?.needsPaper && !hasPaper(state.files)) return fail(new Error(NO_PAPER));
    const roleId = start.settings.team.find((r) => r.kind === info?.role)?.id ?? "moderator";
    const isSide = place === "side";
    const openAt = (id: string) => follow({ threadId: id, roleId, parentId: isSide ? threadId : undefined });

    const isWaiting = (t: Thread) =>
      t.parentId === threadId && !t.settledAt && isSameTask(drafts[boxKey(t.id, roleId)]?.task, task);
    const waiting = isSide && state.threads.find(isWaiting);
    if (waiting) return openAt(waiting.id);

    const [question, more] = task.questions.flatMap((id) => findQuestion(id) ?? []);
    const title =
      question && !more ? `${numberOf(question.id)} ${withoutHint(question.text)}`.slice(0, 60) : info?.title;
    const path = isSide ? `threads/${threadId}/fork` : "threads";
    const thread =
      place === "here" ? { id: threadId } : await act<Thread>("POST", path, isSide ? { title, side: true } : { title });
    if (!thread) return;
    setDraft(boxKey(thread.id, roleId), { task });
    openAt(thread.id);
  };
}

interface TaskButtonProps {
  label: string;
  task: string;
  questions?: string[];
  primary?: boolean;
}

export function TaskButton({ label, task, questions = [], primary }: TaskButtonProps) {
  const { main, state } = useApp();
  const prepareTask = usePrepareTask();
  const [menu, setMenu] = useState<MenuAt>();
  const prepare = (place: Place, threadId = main.id) => void prepareTask({ id: task, questions }, place, threadId);
  const others = state.threads
    .filter((t) => t.id !== main.id && !t.settledAt && !t.parentId && !t.empty)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_OTHERS);
  const items = [
    {
      label: `Side chat of ${main.title}`,
      note: "knows the main thread, and stays out of it",
      run: () => prepare("side"),
    },
    { label: main.title, note: "in the main thread itself", run: () => prepare("here") },
    { label: "New conversation", note: "a new team that starts from your saved answers", run: () => prepare("new") },
    ...others.map((t) => ({ label: t.title, note: "in this conversation", run: () => prepare("here", t.id) })),
  ];
  const look = `button ${primary ? "primary" : ""}`;
  return (
    <span className="split">
      <button
        type="button"
        className={look}
        title={`Opens a side chat of ${main.title}. It starts when you send`}
        onClick={() => prepare("side")}
      >
        {label}
      </button>
      <button
        type="button"
        className={look}
        aria-label={`Choose where: ${label}`}
        title="Choose where"
        onClick={(e) => setMenu({ ...below(e), items })}
      >
        <Icon name="down" />
      </button>
      {menu && <Menu at={menu} onClose={() => setMenu(undefined)} />}
    </span>
  );
}
