import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatState, Message, Role, RoleKind, Thread } from "../../../model.ts";
import type { Agent } from "../agents.tsx";
import { focusBox, useApp } from "../context.ts";
import { boxKey, giveBack } from "../drafts.ts";
import { Shown } from "../files/FileView.tsx";
import { Activity } from "../ui/Activity.tsx";
import { clock } from "../ui/time.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { Asked } from "./Asked.tsx";
import { Bubble } from "./Bubble.tsx";
import { Composer } from "./Composer.tsx";
import { QueuedBubble } from "./QueuedBubble.tsx";
import { Quoting } from "./Quotes.tsx";
import { SuggestionLine } from "./Suggestion.tsx";
import { Undo } from "./Undo.tsx";

const ABOUT: Record<RoleKind, string> = {
  moderator: "Leads the conversation, asks the advisors, and fills in the questionnaire with you.",
  advisor: "Gives an independent view on your story, claims and experiments.",
  explorer: "Does the deep literature search and writes the related-work notes.",
  citations: "Answers questions about prior work and checks your citations.",
  writer: "Writes the LaTeX, tables and figures.",
  reviewer: "Sees only the paper. Start a fresh review from Tasks, then ask follow-up questions here.",
};

export function useTeam(thread: Thread): Role[] {
  return useApp().start.settings.team.map((r) => ({ ...r, ...thread.models[r.id] }));
}

export function RoleTabs({
  thread,
  chats,
  roleId,
  onRole,
}: {
  thread: Thread;
  chats: ChatState[];
  roleId: string;
  onRole(id: string): void;
}) {
  const { state } = useApp();
  return (
    <div className="people" role="tablist" aria-label="Team">
      {useTeam(thread).map((r) => {
        const asks = state.approvals.some((a) => a.threadId === thread.id && a.roleId === r.id);
        return (
          <button key={r.id} role="tab" aria-selected={r.id === roleId} onClick={() => onRole(r.id)}>
            {r.name}
            <Activity asks={asks} busy={chats.find((c) => c.roleId === r.id)?.busy} />
          </button>
        );
      })}
    </div>
  );
}

export function Chat({ thread, chats, roleId }: { thread: Thread; chats: ChatState[]; roleId: string }) {
  const { state, act, setDraft } = useApp();
  const team = useTeam(thread);
  const role = team.find((r) => r.id === roleId) ?? team[0];
  const chat = chats.find((c) => c.roleId === role?.id);
  const area = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lastTop = useRef(0);
  const lastCount = useRef(0);
  const [isEarlierShown, setEarlierShown] = useState(false);
  const approvals = state.approvals.filter((a) => a.threadId === thread.id && a.roleId === role?.id);
  const messages = chat?.messages;
  const newest = messages?.at(-1);
  const count = messages?.length ?? 0;
  // Changes whenever the end of the chat grows.
  const tail = [count, newest?.text.length, newest?.ask?.reply.length, chat?.queue.length, approvals.length].join("/");

  useLayoutEffect(() => {
    follow.current = true;
    lastCount.current = 0;
  }, [roleId, thread.id]);
  useEffect(() => {
    // After going back, Undo is at the end.
    if (count < lastCount.current) follow.current = true;
    lastCount.current = count;
    if (follow.current) end.current?.scrollIntoView({ block: "end" });
  }, [count, tail, roleId, thread.id]);
  const isShown = Boolean(role && messages);
  // A suggestion takes its space from the messages.
  useEffect(() => {
    if (!isShown || !area.current) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) end.current?.scrollIntoView({ block: "end" });
    });
    observer.observe(area.current);
    return () => observer.disconnect();
  }, [isShown]);
  if (!role || !chat || !messages) return null;

  const hidden = thread.parentId && !isEarlierShown ? chat.inherited : 0;
  const shown = messages.slice(hidden);
  const parent = state.threads.find((t) => t.id === (thread.parentId ?? thread.forkedFrom));
  const hasLibrary = state.files.some((f) => f.path.startsWith("library/"));
  const key = boxKey(thread.id, role.id);
  return (
    <div className="chat">
      <div
        className="messages"
        ref={area}
        onScroll={(e) => {
          const s = e.currentTarget;
          if (s.scrollTop < lastTop.current - 4) follow.current = false;
          if (s.scrollHeight - s.scrollTop - s.clientHeight < 60) follow.current = true;
          lastTop.current = s.scrollTop;
        }}
      >
        {thread.parentId && (
          <p className="divider">
            <span>
              Side chat of {parent?.title ?? "a deleted chat"}.{" "}
              {chat.inherited ? `${role.name} remembers it up to here` : "Same moment, same team"}
            </span>
            {hidden > 0 && (
              <button className="link" onClick={() => setEarlierShown(true)}>
                Show earlier messages
              </button>
            )}
          </p>
        )}
        {!shown.length && !chat.queue.length && (
          <div className="empty">
            <h2>{role.name}</h2>
            <p className="muted">{ABOUT[role.kind]}</p>
            {role.kind === "moderator" && !thread.parentId && (
              <div className="chips">
                {hasLibrary && (
                  <button
                    className="chip"
                    onClick={() => {
                      setDraft(key, { task: { id: "read", questions: [] } });
                      focusBox(key);
                    }}
                  >
                    Read my material and tell me what you understood
                  </button>
                )}
                <button
                  className="chip"
                  onClick={() => {
                    const text = "I want to work out the story of this paper with you. Start with your first question.";
                    setDraft(key, giveBack({ text }));
                    focusBox(key);
                  }}
                >
                  Start with the first question
                </button>
              </div>
            )}
          </div>
        )}
        <Timeline messages={shown} all={messages} chat={chat} thread={thread} role={role} />
        {thread.forkedFrom && !thread.parentId && chat.inherited > 0 && chat.inherited === messages.length && (
          <p className="divider">
            <span>Forked from {parent?.title ?? "a deleted chat"}</span>
          </p>
        )}
        {approvals.map((a) => (
          <ApprovalCard key={a.id} a={a} />
        ))}
        {chat.busy && !approvals.length && (
          <p className="thinking">
            <span className="pulse" /> {chat.activity || "Thinking"}…
          </p>
        )}
        {chat.queue.map((q) => (
          <QueuedBubble key={q.id} q={q} thread={thread} role={role} isBusy={chat.busy} />
        ))}
        {thread.canUndo && !chat.busy && <Undo thread={thread} />}
        {thread.settledAt && (
          <p className="divider">
            <span>Settled {clock(thread.settledAt)}</span>
            <button className="link" onClick={() => void act("PATCH", `threads/${thread.id}`, { settled: false })}>
              Un-settle
            </button>
          </p>
        )}
        <div ref={end} />
      </div>
      <Quoting key={`quote-${key}`} area={area} thread={thread} role={role} />
      <Composer
        key={key}
        thread={thread}
        role={role}
        chat={chat}
        onSent={() => {
          follow.current = true;
        }}
      />
    </div>
  );
}

function agentChange(last: Message["via"], next: Message["via"], role: Role, harnesses: Agent[]) {
  if (!next || !last) return "";
  const { harness, model } = next;
  const tool = (id: string) => harnesses.find((h) => h.id === id)?.name ?? id;
  if (last.harness !== harness)
    return `${role.name} moved from ${tool(last.harness)} to ${tool(harness)}. The conversation was handed over`;
  const models = harnesses.find((h) => h.id === harness)?.status?.models;
  return last.model === model
    ? ""
    : `${role.name} now uses ${models?.find((x) => x.id === model)?.name ?? (model || "the default model")}`;
}

interface TimelineProps {
  messages: Message[];
  all: Message[];
  chat: ChatState;
  thread: Thread;
  role: Role;
}

function Timeline({ messages, all, chat, thread, role }: TimelineProps) {
  const { state, start } = useApp();
  const items: ReactNode[] = [];
  let via = all.slice(0, all.length - messages.length).findLast((m) => m.via)?.via;
  const newestTurn = all.at(-1)?.turn;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i] as Message;
    const change = agentChange(via, m.via, role, start.harnesses);
    via = m.via ?? via;
    if (change)
      items.push(
        <p key={`${m.id}-via`} className="divider">
          <span>{change}</span>
        </p>,
      );
    if (m.show) items.push(<Shown key={m.id} show={m.show} />);
    else if (m.proposalId) {
      const proposal = state.project.proposals.find((p) => p.id === m.proposalId);
      if (proposal) items.push(<SuggestionLine key={m.id} p={proposal} />);
    } else if (m.ask) {
      const asks = [m];
      while (messages[i + 1]?.ask) asks.push(messages[++i] as Message);
      const summary = messages.slice(i + 1).find((x) => x.turn === m.turn && x.from === role.id && x.text);
      items.push(<Asked key={m.id} asks={asks} after={summary} />);
    } else
      items.push(<Bubble key={m.id} m={m} thread={thread} role={role} isLive={chat.busy && m.turn === newestTurn} />);
  }
  return items;
}
