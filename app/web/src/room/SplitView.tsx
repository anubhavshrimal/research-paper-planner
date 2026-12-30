import { useEffect } from "react";
import type { ChatState, Thread } from "../../../model.ts";
import { Chat, useTeam } from "../chat/Chat.tsx";
import { useApp } from "../context.ts";
import { Activity } from "../ui/Activity.tsx";
import type { Row } from "./Panes.tsx";
import { columns, newRow, Panes, useRows, without } from "./Panes.tsx";

const MODERATOR = "moderator";
const moderatorBelow = (ids: string[]): Row[] => [
  { id: newRow(), size: 1, panes: ids.map((id) => ({ id, size: 1 })) },
  { id: newRow(), size: 1.3, panes: [{ id: MODERATOR, size: 1 }] },
];

function withPane(rows: Row[], id: string): Row[] {
  const isModeratorAlone = rows.length > 1 && !rows[0]?.panes.some((p) => p.id === MODERATOR);
  const target = isModeratorAlone ? 0 : rows.length - 1;
  return rows.map((row, i) => (i === target ? { ...row, panes: [...row.panes, { id, size: 1 }] } : row));
}

export function SplitView({ thread, chats, storageKey }: { thread: Thread; chats: ChatState[]; storageKey: string }) {
  const { state, roleOf, setRole } = useApp();
  const team = useTeam(thread);
  const advisors = team.filter((r) => r.kind === "advisor").map((r) => r.id);
  const [rows, setRows] = useRows(
    storageKey,
    columns([MODERATOR, ...advisors.slice(0, 2)]),
    team.map((r) => r.id),
  );
  const shown = rows.flatMap((r) => r.panes.map((p) => p.id));
  const others = shown.filter((id) => id !== MODERATOR);
  const arranged = others.length ? others : advisors;

  const hide = (id: string) => {
    setRows(without(rows, id));
    for (const [threadId, roleId] of Object.entries(roleOf)) if (roleId === id) setRole(threadId, MODERATOR);
  };
  const wanted = roleOf[thread.id] ?? MODERATOR;
  const isMissing = !shown.includes(wanted) && team.some((r) => r.id === wanted);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new teammate opens a pane
  useEffect(() => {
    if (isMissing) setRows(withPane(rows, wanted));
  }, [wanted, isMissing]);

  return (
    <div className="splitview">
      <div className="panes-bar" role="group" aria-label="Who to show">
        {team
          .filter((r) => r.kind !== MODERATOR)
          .map((r) => {
            const chat = chats.find((c) => c.roleId === r.id);
            const isWaiting = state.approvals.some((a) => a.threadId === thread.id && a.roleId === r.id);
            const isShown = shown.includes(r.id);
            const hasMessages = chat && chat.messages.length > chat.inherited;
            return (
              <button
                key={r.id}
                className="chip"
                aria-pressed={isShown}
                onClick={() => (isShown ? hide(r.id) : setRows(withPane(rows, r.id)))}
              >
                {r.name}
                <Activity asks={isWaiting} busy={chat?.busy} />
                {!isWaiting && !chat?.busy && hasMessages && <span className="has" title="Has messages here" />}
              </button>
            );
          })}
        <span className="grow" />
        <button className="link small" onClick={() => setRows(columns([MODERATOR, ...arranged]))}>
          Columns
        </button>
        <button className="link small" onClick={() => setRows(moderatorBelow(arranged))}>
          Moderator below
        </button>
      </div>
      <Panes
        rows={rows}
        onRows={setRows}
        title={(id) => team.find((r) => r.id === id)?.name ?? id}
        fixed={MODERATOR}
        onHide={hide}
        render={(id) => <Chat thread={thread} chats={chats} roleId={id} />}
      />
    </div>
  );
}
