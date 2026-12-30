import { useEffect, useState } from "react";
import { Chat, RoleTabs } from "../chat/Chat.tsx";
import { useApp } from "../context.ts";
import { remember, remembered } from "../storage.ts";
import { Icon } from "../ui/Icon.tsx";
import { AddToChat } from "./AddToChat.tsx";
import { Divider } from "./Panes.tsx";
import { SidePanel } from "./SidePanel.tsx";
import { SplitView } from "./SplitView.tsx";

const PANEL_WIDTH = 340;
const MIN_PANEL = 260;
const MIN_CHAT = 320;

export function Room() {
  const { state, open, threadId, go, roleOf, setRole, panel, setPanel, main } = useApp();
  const viewKey = `rpp-view-${state.project.id}`;
  const [isSplit, setSplit] = useState(() => remembered(`${viewKey}-split`, false));
  const [width, setWidth] = useState(() => remembered("rpp-panel-width", 0));
  useEffect(() => remember(`${viewKey}-split`, isSplit), [viewKey, isSplit]);
  useEffect(() => remember("rpp-panel-width", width), [width]);

  const current = open[threadId];
  if (!current) return <p className="center muted">Opening…</p>;
  const { thread, chats } = current;
  const parent = state.threads.find((t) => t.id === thread.parentId);
  const roleId = roleOf[threadId] ?? "moderator";
  const resize = (pixels: number, total: number) =>
    setWidth((w) => {
      const now = w || document.querySelector(".panel")?.getBoundingClientRect().width || PANEL_WIDTH;
      return Math.max(MIN_PANEL, Math.min(total - MIN_CHAT, now - pixels));
    });

  return (
    <div className="room">
      <section className="talk">
        <div className="roombar">
          {parent && (
            <button className="link small parent" onClick={() => go("room", parent.id)}>
              <Icon name="back" />
              {parent.title}
            </button>
          )}
          <b className="threadname" title={thread.title}>
            {thread.title}
          </b>
          {thread.id === main.id && thread.title !== "Main thread" && <span className="maintag">main</span>}
          <span className="grow" />
          {parent && <AddToChat thread={thread} chats={chats} />}
          <div className="seg">
            <button aria-pressed={!isSplit} onClick={() => setSplit(false)}>
              Chat
            </button>
            <button aria-pressed={isSplit} onClick={() => setSplit(true)}>
              Side by side
            </button>
          </div>
          <button
            className={`ib ${panel ? "on" : ""}`}
            aria-label="Side panel"
            title={panel ? "Close the side panel" : "Open the side panel"}
            aria-pressed={panel}
            onClick={() => setPanel(!panel)}
          >
            <Icon name="side" />
          </button>
        </div>
        {isSplit ? (
          <SplitView thread={thread} chats={chats} storageKey={`${viewKey}-layout`} />
        ) : (
          <>
            <RoleTabs thread={thread} chats={chats} roleId={roleId} onRole={(id) => setRole(threadId, id)} />
            <Chat thread={thread} chats={chats} roleId={roleId} />
          </>
        )}
      </section>
      {panel && <Divider label="Resize the side panel" onMove={resize} />}
      {panel && <SidePanel width={width} />}
    </div>
  );
}
