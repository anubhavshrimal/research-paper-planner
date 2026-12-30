import type { KeyboardEvent, MouseEvent } from "react";
import { useState } from "react";
import type { Thread, ThreadInfo } from "../../model.ts";
import { QUESTIONS, VENUES } from "../../questionnaire.ts";
import type { Page } from "./context.ts";
import { useApp } from "./context.ts";
import { useTitle } from "./replacement.ts";
import { Activity } from "./ui/Activity.tsx";
import type { IconName } from "./ui/Icon.tsx";
import { Icon, IconButton } from "./ui/Icon.tsx";
import type { MenuAt } from "./ui/Menu.tsx";
import { Menu } from "./ui/Menu.tsx";

const PAGES: [Page, string, IconName][] = [
  ["questions", "Questions", "list"],
  ["files", "Files", "folder"],
  ["tasks", "Tasks", "spark"],
  ["guides", "Guides", "book"],
  ["team", "Team", "people"],
];

export function Sidebar({ page, isOffline }: { page: Page; isOffline: boolean }) {
  const { state, go, act } = useApp();
  const { project } = state;
  const answered = Object.values(project.answers).filter((a) => a.text.trim()).length;
  const waiting = project.proposals.filter((p) => p.status === "open").length;
  return (
    <nav className="side">
      <a className="back" href="#/">
        <Icon name="back" /> All papers
      </a>
      <Title />
      <label className="venue">
        <span className="sr">Venue</span>
        <select value={project.venue} onChange={(e) => void act("PATCH", "", { venue: e.target.value })}>
          {Object.entries(VENUES).map(([id, { name }]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="pages">
        {PAGES.map(([id, name, icon]) => (
          <button
            key={id}
            className={page === id ? "on" : ""}
            aria-current={page === id ? "page" : undefined}
            onClick={() => go(id)}
          >
            <Icon name={icon} /> {name}
            {id === "questions" && (
              <span className="count">
                {answered}/{QUESTIONS.length}
              </span>
            )}
          </button>
        ))}
      </div>
      <Conversations isRoom={page === "room"} />
      {waiting > 0 && (
        <button className="hint" onClick={() => go("questions")}>
          {waiting} suggested {waiting === 1 ? "answer" : "answers"} to check
        </button>
      )}
      {isOffline && <p className="hint bad">The app is not responding. Check the terminal.</p>}
    </nav>
  );
}

function Conversations({ isRoom }: { isRoom: boolean }) {
  const { state, threadId, main, go, act } = useApp();
  const { threads } = state;
  const [isSettledShown, setSettledShown] = useState(false);
  const sideChats = (t: ThreadInfo) => threads.filter((c) => c.parentId === t.id);
  const top = threads.filter((t) => !t.parentId || !threads.some((p) => p.id === t.parentId));
  const isPutAway = (t: ThreadInfo) => t.settledAt && sideChats(t).every((c) => c.settledAt);
  const active = top
    .filter((t) => !isPutAway(t))
    .sort((a, b) => Number(b.id === main.id) - Number(a.id === main.id) || b.updatedAt.localeCompare(a.updatedAt));
  const settled = top.filter(isPutAway).sort((a, b) => (b.settledAt ?? "").localeCompare(a.settledAt ?? ""));

  const openNew = async () => {
    const unused = active.find((t) => t.empty && t.id !== main.id && t.unnamed);
    const thread = unused ?? (await act<Thread>("POST", "threads", {}));
    if (thread) go("room", thread.id);
  };
  const settle = async (t: ThreadInfo) => {
    const isOpen = isRoom && [t, ...sideChats(t)].some((x) => x.id === threadId);
    if ((await act("PATCH", `threads/${t.id}`, { settled: !t.settledAt })) && !t.settledAt && isOpen)
      go("room", main.id);
  };
  const remove = async (t: ThreadInfo) => {
    const what = `"${t.title}"${sideChats(t).length ? " and its side chats" : ""}`;
    if (!confirm(`Delete ${what}?\n\nFiles and accepted answers stay. The chat moves to the trash folder.`)) return;
    if ((await act("DELETE", `threads/${t.id}`)) && threadId === t.id) go("room", t.parentId ?? main.id);
  };
  const row = (t: ThreadInfo) => (
    <Conversation key={t.id} t={t} isRoom={isRoom} onSettle={() => void settle(t)} onRemove={() => void remove(t)} />
  );
  const family = (t: ThreadInfo) => [t, ...sideChats(t)].map(row);
  return (
    <div className="threads">
      <div className="thead">
        <button className="tname" onClick={() => go("room", main.id)}>
          <Icon name="chat" /> Room
        </button>
        <IconButton name="plus" label="New conversation" onClick={() => void openNew()} />
      </div>
      {active.map(family)}
      {settled.length > 0 && (
        <button className="settledhead" aria-expanded={isSettledShown} onClick={() => setSettledShown(!isSettledShown)}>
          Settled <span className="count">{settled.length}</span>
          <Icon name={isSettledShown ? "up" : "down"} />
        </button>
      )}
      {isSettledShown && settled.map(family)}
    </div>
  );
}

function Conversation({
  t,
  isRoom,
  onSettle,
  onRemove,
}: {
  t: ThreadInfo;
  isRoom: boolean;
  onSettle(): void;
  onRemove(): void;
}) {
  const { threadId, main, go, act, side, panel, openSideChat } = useApp();
  const [menu, setMenu] = useState<Pick<MenuAt, "x" | "y">>();
  const [isRenaming, setRenaming] = useState(false);
  const name = useTitle(`name/${t.id}`, "The name", t.title, `threads/${t.id}`);
  const isMain = t.id === main.id;
  const canSettle = !t.parentId && !isMain;
  const isBeside = threadId === t.parentId && panel && side.active === `chat:${t.id}`;
  const isOpen = isRoom && (threadId === t.id || isBeside);

  const fork = async () => {
    const copy = await act<Thread>("POST", `threads/${t.id}/fork`, {});
    if (copy) go("room", copy.id);
  };
  const promote = async () => {
    if (await act("POST", `threads/${t.id}/promote`, {})) go("room", t.id);
  };
  const items: MenuAt["items"] = [
    { label: "Rename…", run: () => setRenaming(true) },
    canSettle &&
      !t.settledAt && {
        label: "Make this the main thread",
        run: () => void act("PATCH", `threads/${t.id}`, { main: true }),
      },
    canSettle && { label: t.settledAt ? "Un-settle" : "Settle", run: onSettle },
    t.parentId && { label: "Open in main view", run: () => go("room", t.id) },
    t.parentId
      ? { label: "Keep as its own conversation", run: () => void promote() }
      : { label: "Fork", disabled: t.empty, run: () => void fork() },
    !isMain && { label: "Delete…", danger: true, run: onRemove },
  ];
  const openMenu = (e: MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  if (isRenaming) {
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") e.currentTarget.blur();
      if (e.key !== "Escape") return;
      name.discard();
      setRenaming(false);
    };
    return (
      <input
        className="rename"
        aria-label="Conversation name"
        ref={name.field}
        value={name.text}
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => name.change(e.target.value)}
        onBlur={() => {
          setRenaming(false);
          name.leave();
        }}
        onKeyDown={onKeyDown}
      />
    );
  }
  return (
    <div
      className={`trow ${isOpen ? "on" : ""} ${t.parentId ? "child" : ""} ${t.settledAt ? "settled" : ""}`}
      onContextMenu={openMenu}
    >
      <button
        className="tname"
        title={t.title}
        aria-current={isOpen ? "page" : undefined}
        onDoubleClick={() => setRenaming(true)}
        onKeyDown={(e) => {
          if (e.key === "F2") setRenaming(true);
        }}
        onClick={() => (t.parentId ? openSideChat(t.id, t.parentId) : go("room", t.id))}
      >
        {t.title}
      </button>
      {isMain && t.title !== "Main thread" && <span className="maintag">main</span>}
      <Activity asks={t.waiting} busy={t.busy} />
      <span className="hov">
        {canSettle && !t.busy && (
          <IconButton
            name={t.settledAt ? "undo" : "check"}
            label={t.settledAt ? "Un-settle conversation" : "Settle conversation"}
            onClick={onSettle}
          />
        )}
        <IconButton name="more" label={`More for ${t.title}`} onClick={openMenu} />
      </span>
      {menu && <Menu at={{ ...menu, items }} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

function Title() {
  const { project } = useApp().state;
  const { field, text, change, leave } = useTitle("title", "The title", project.title, "");
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.currentTarget.blur();
  };
  return (
    <textarea
      className="title"
      aria-label="Paper title"
      rows={3}
      ref={field}
      value={text}
      onChange={(e) => change(e.target.value.replaceAll("\n", " "))}
      onBlur={leave}
      onKeyDown={onKeyDown}
    />
  );
}
