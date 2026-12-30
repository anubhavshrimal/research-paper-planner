import type { MouseEvent } from "react";
import { useEffect, useState } from "react";
import type { Thread } from "../../../model.ts";
import { BUILT_PDF } from "../../../model.ts";
import { Chat, RoleTabs } from "../chat/Chat.tsx";
import { focusBox, useApp, withTab } from "../context.ts";
import { boxKey } from "../drafts.ts";
import { FileView } from "../files/FileView.tsx";
import { GROUPS } from "../files/groups.ts";
import { Icon, IconButton } from "../ui/Icon.tsx";
import type { MenuAt } from "../ui/Menu.tsx";
import { below, Menu } from "../ui/Menu.tsx";
import { AddToChat } from "./AddToChat.tsx";
import { QuestionList } from "./QuestionList.tsx";

const chatOf = (tab: string) => (tab.startsWith("chat:") ? tab.slice("chat:".length) : "");
const fileOf = (tab: string) => (tab.startsWith("file:") ? tab.slice("file:".length) : "");

export function SidePanel({ width }: { width: number }) {
  const { state, open, threadId, watch, side, setSide, go, act, setPanel, openFile, drafts } = useApp();
  const [menu, setMenu] = useState<MenuAt>();
  const threadOf = (tab: string) => state.threads.find((t) => t.id === chatOf(tab));
  const tabs = side.tabs.filter((t) => !chatOf(t) || threadOf(t));
  const active = tabs.includes(side.active) ? side.active : (tabs.at(-1) ?? "");
  const chatId = chatOf(active);
  const isSideChat = Boolean(state.threads.find((t) => t.id === threadId)?.parentId);

  useEffect(() => watch(chatId), [chatId, watch]);
  useEffect(() => {
    document.querySelector(".tabscroll [aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  const show = (tab: string) => setSide(threadId, withTab({ ...side, tabs }, tab));
  const nameOf = (tab: string) => {
    if (tab === "questions") return "Questions";
    if (tab === "files") return "Files";
    if (fileOf(tab) === BUILT_PDF) return "PDF";
    return fileOf(tab).split("/").at(-1) || (threadOf(tab)?.title ?? "");
  };

  const isUnused = (id: string) => {
    const hasDraft = Object.entries(drafts).some(
      ([key, d]) =>
        key.startsWith(boxKey(id, "")) && (d.text.trim() || d.quotes.length || Object.keys(d.sending ?? {}).length),
    );
    return !hasDraft && open[id]?.chats.every((c) => c.messages.length <= c.inherited && !c.busy && !c.queue.length);
  };
  const close = (closed: string[]) => {
    const rest = tabs.filter((t) => !closed.includes(t));
    const position = tabs.slice(0, tabs.indexOf(active)).filter((t) => !closed.includes(t)).length;
    setSide(threadId, { tabs: rest, active: rest.includes(active) ? active : (rest[position] ?? rest.at(-1) ?? "") });
    if (!rest.length) setPanel(false);
    for (const id of closed.map(chatOf)) if (id && isUnused(id)) void act("DELETE", `threads/${id}?unused`);
  };
  const onCloseClick = (e: MouseEvent, tab: string) => {
    close([tab]);
    const isKeyboard = e.detail === 0;
    if (isKeyboard) setTimeout(() => document.querySelector<HTMLElement>(".tabscroll [aria-selected=true]")?.focus());
  };
  const startSideChat = async () => {
    const thread = await act<Thread>("POST", `threads/${threadId}/fork`, { side: true });
    if (!thread) return;
    watch(thread.id);
    show(`chat:${thread.id}`);
    focusBox(boxKey(thread.id, "moderator"));
  };
  const deleteSideChat = ({ id, title }: Thread) => {
    if (!confirm(`Delete the side chat "${title}"?\n\nFiles and accepted answers stay.`)) return;
    setSide(threadId, { tabs: tabs.filter((t) => t !== `chat:${id}`), active: "questions" });
    void act("DELETE", `threads/${id}`);
  };

  const closedChats = state.threads.filter((t) => t.parentId === threadId && !tabs.includes(`chat:${t.id}`));
  const addItems: MenuAt["items"] = [
    !isSideChat && {
      label: "New side chat",
      note: "knows this conversation, and stays out of it",
      run: () => void startSideChat(),
    },
    { label: "Questions", run: () => show("questions") },
    { label: "Files", run: () => show("files") },
    { label: "PDF", run: () => show(`file:${BUILT_PDF}`) },
    ...closedChats.map((t) => ({ label: t.title, note: "side chat", run: () => show(`chat:${t.id}`) })),
  ];
  const tabItems = (tab: string, i: number): MenuAt["items"] => [
    chatOf(tab) && { label: "Open in main view", run: () => go("room", chatOf(tab)) },
    { label: "Close", run: () => close([tab]) },
    { label: "Close others", disabled: tabs.length < 2, run: () => close(tabs.filter((t) => t !== tab)) },
    { label: "Close to the right", disabled: i === tabs.length - 1, run: () => close(tabs.slice(i + 1)) },
    { label: "Close all", run: () => close(tabs) },
  ];

  const body = () => {
    if (active === "questions") return <QuestionList />;
    if (active === "files") return <FileList onOpen={openFile} />;
    if (fileOf(active))
      return <FileView path={fileOf(active)} line={side.line} onOpen={openFile} onClose={() => close([active])} />;
    if (!active) return <p className="center muted">Use + to open something here.</p>;
    return <SideChat threadId={chatId} onDelete={deleteSideChat} onClose={() => close([active])} />;
  };

  return (
    <aside className="panel" style={width ? { width } : undefined}>
      <div className="tabstrip">
        <div className="tabscroll" role="tablist">
          {tabs.map((tab, i) => (
            <div key={tab} className="tab" role="presentation">
              <button
                role="tab"
                aria-selected={tab === active}
                title={fileOf(tab) || nameOf(tab)}
                onClick={() => setSide(threadId, { active: tab, line: undefined })}
                onAuxClick={(e) => {
                  if (e.button === 1) close([tab]);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, items: tabItems(tab, i) });
                }}
              >
                {threadOf(tab)?.busy && <span className="pulse" />}
                <span className="cut">{nameOf(tab)}</span>
              </button>
              <IconButton name="close" label={`Close ${nameOf(tab)}`} onClick={(e) => onCloseClick(e, tab)} />
            </div>
          ))}
        </div>
        <IconButton name="plus" label="Add a tab" onClick={(e) => setMenu({ ...below(e), items: addItems })} />
        <IconButton name="close" label="Close the side panel" onClick={() => setPanel(false)} />
      </div>
      {body()}
      {menu && <Menu at={menu} onClose={() => setMenu(undefined)} />}
    </aside>
  );
}

function SideChat({
  threadId,
  onDelete,
  onClose,
}: {
  threadId: string;
  onDelete(thread: Thread): void;
  onClose(): void;
}) {
  const { open, go, roleOf, setRole } = useApp();
  const current = open[threadId];
  if (!current) return <p className="center muted">Opening…</p>;
  const { thread, chats } = current;
  const roleId = roleOf[threadId] ?? "moderator";
  return (
    <>
      <header className="sidehead">
        <b>{thread.title}</b>
        <AddToChat thread={thread} chats={chats} />
        <IconButton name="expand" label="Open in main view" onClick={() => go("room", threadId)} />
        <IconButton name="trash" label="Delete side chat" onClick={() => onDelete(thread)} />
        <IconButton name="close" label="Close side chat" onClick={onClose} />
      </header>
      <RoleTabs thread={thread} chats={chats} roleId={roleId} onRole={(id) => setRole(threadId, id)} />
      <Chat thread={thread} chats={chats} roleId={roleId} />
    </>
  );
}

function FileList({ onOpen }: { onOpen(path: string): void }) {
  const { files } = useApp().state;
  return (
    <div className="qlist">
      {GROUPS.map(({ folder, name }) => {
        const inside = files.filter((f) => f.path.startsWith(`${folder}/`));
        if (!inside.length) return null;
        return (
          <section key={folder}>
            <h4>{name}</h4>
            <ul className="filelist">
              {inside.map((f) => (
                <li key={f.path}>
                  <Icon name="file" />
                  <button onClick={() => onOpen(f.path)}>{f.path.slice(folder.length + 1)}</button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
