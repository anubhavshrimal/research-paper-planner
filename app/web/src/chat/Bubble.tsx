import { useState } from "react";
import type { Message, Role, Thread } from "../../../model.ts";
import { useApp, useName } from "../context.ts";
import { Icon, IconButton } from "../ui/Icon.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { clock } from "../ui/time.ts";
import { Folded } from "./Folded.tsx";
import { Quotes } from "./Quotes.tsx";
import { Rewind } from "./Rewind.tsx";

export function Bubble({ m, thread, role, isLive }: { m: Message; thread: Thread; role: Role; isLive: boolean }) {
  const { act, go, fail } = useApp();
  const name = useName();
  const [isEditing, setEditing] = useState(false);
  const startsTurn = Boolean(m.via);
  const mine = m.from === "you";
  const copy = () => void navigator.clipboard.writeText(m.text).catch(fail);
  const fork = async () => {
    const t = await act<Thread>("POST", `threads/${thread.id}/fork`, { roleId: role.id, turnId: m.turn });
    if (t) go("room", t.id);
  };
  return (
    <article className={`bubble ${startsTurn ? (mine ? "mine" : "handed") : ""} ${m.status}`}>
      {!mine && <span className="from">{name(m.from)}</span>}
      {m.added?.map((title, i) => (
        <span key={i} className="chip">
          <Icon name="chat" />
          {title}
        </span>
      ))}
      <Quotes quotes={m.quotes} />
      <div data-from={m.from}>{startsTurn ? <Folded text={m.text} /> : <Markdown text={m.text} />}</div>
      {m.status === "stopped" && <p className="muted small">{m.text ? "Stopped here." : "Stopped."}</p>}
      {m.status !== "working" && (
        <div className="acts">
          <span>{clock(m.at)}</span>
          {startsTurn && (
            <IconButton name="edit" label="Edit from here" disabled={isLive} onClick={() => setEditing(true)} />
          )}
          <IconButton name="copy" label="Copy" onClick={copy} />
          {!startsTurn && m.status !== "error" && (
            <IconButton name="fork" label="Fork from this response" disabled={isLive} onClick={() => void fork()} />
          )}
        </div>
      )}
      {isEditing && <Rewind m={m} thread={thread} role={role} onClose={() => setEditing(false)} />}
    </article>
  );
}
