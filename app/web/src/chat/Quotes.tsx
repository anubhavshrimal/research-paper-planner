import type { ReactNode, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Quote, Role, Thread } from "../../../model.ts";
import { MAX_QUOTE } from "../../../model.ts";
import { focusBox, useApp, useName } from "../context.ts";
import { boxKey } from "../drafts.ts";
import { Icon } from "../ui/Icon.tsx";
import { useOutsideClick } from "../ui/outside.ts";

interface Spot {
  x: number;
  y: number;
}
interface Marked extends Spot {
  quote: Quote;
}

function marked(area: HTMLElement): Marked | undefined {
  const s = getSelection();
  if (!s?.rangeCount || s.isCollapsed) return undefined;
  const range = s.getRangeAt(0).cloneRange();
  const start = range.startContainer;
  const source = (start instanceof Element ? start : start.parentElement)?.closest<HTMLElement>("[data-from]");
  if (!source || !area.contains(source) || source.closest("dialog")) return undefined;
  if (!source.contains(range.endContainer)) {
    // A triple click ends at the start of whatever comes next. Text from another message is not one quote.
    const rest = range.cloneRange();
    rest.setStartAfter(source);
    if (rest.toString().trim()) return undefined;
    range.setEnd(source, source.childNodes.length);
  }
  const text = s.toString().trim();
  const r = range.getBoundingClientRect();
  const box = area.getBoundingClientRect();
  if (!text || r.bottom < box.top || r.top > box.bottom) return undefined;
  return { x: r.left, y: Math.max(box.top, r.top), quote: { from: source.dataset.from ?? "", text, comment: "" } };
}

export function Quoting({
  area,
  thread,
  role,
}: {
  area: RefObject<HTMLDivElement | null>;
  thread: Thread;
  role: Role;
}) {
  const { setDraft, act, follow } = useApp();
  const [at, setAt] = useState<Marked>();
  const [writing, setWriting] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const key = boxKey(thread.id, role.id);

  useEffect(() => {
    if (writing) return;
    let timer = 0;
    let down = false;
    const look = () => {
      clearTimeout(timer);
      if (!down) timer = window.setTimeout(() => setAt(area.current ? marked(area.current) : undefined), 100);
    };
    const onDown = (e: Event) => {
      down = !bar.current?.contains(e.target as Node);
    };
    const onUp = () => {
      down = false;
      look();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!bar.current || bar.current.contains(e.target as Node)) return;
      if (e.key === "Escape") getSelection()?.removeAllRanges();
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        bar.current.querySelector<HTMLElement>("button:enabled")?.focus();
      }
    };
    document.addEventListener("selectionchange", look);
    document.addEventListener("scroll", look, true);
    addEventListener("pointerdown", onDown, true);
    addEventListener("pointerup", onUp, true);
    addEventListener("pointercancel", onUp, true);
    addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", look);
      document.removeEventListener("scroll", look, true);
      removeEventListener("pointerdown", onDown, true);
      removeEventListener("pointerup", onUp, true);
      removeEventListener("pointercancel", onUp, true);
      removeEventListener("keydown", onKey, true);
    };
  }, [writing, area]);

  if (!at) return null;
  const close = () => {
    getSelection()?.removeAllRanges();
    setWriting(false);
    setAt(undefined);
  };
  const cite = (comment: string) => {
    setDraft(key, (now) => ({ quotes: [...now.quotes, { ...at.quote, comment }] }));
    close();
  };
  const ask = async () => {
    close();
    const parentId = thread.parentId ?? thread.id;
    const t = await act<Thread>("POST", `threads/${parentId}/fork`, { side: true });
    if (!t) return;
    setDraft(boxKey(t.id, role.id), { quotes: [at.quote] });
    follow({ threadId: t.id, parentId, roleId: role.id });
  };
  if (writing) return <CommentBox quote={at.quote} at={at} label="Add" box={key} onDone={cite} onClose={close} />;
  const long = at.quote.text.length > MAX_QUOTE;
  return (
    <Floating at={at} boxRef={bar} className="quotebar" label="Selected text">
      <button type="button" disabled={long} onClick={() => setWriting(true)}>
        <Icon name="quote" />
        {long ? "Select less text" : "Cite"}
      </button>
      {!long && (
        <button type="button" onClick={() => void ask()}>
          <Icon name="chat" />
          Ask in side chat
        </button>
      )}
    </Floating>
  );
}

export function CommentBox({
  quote,
  at,
  label,
  box: messageBox,
  onDone,
  onClose,
}: {
  quote: Quote;
  at: Spot;
  label: string;
  box: string;
  onDone(comment: string): void;
  onClose(): void;
}) {
  const [text, setText] = useState(quote.comment);
  const box = useRef<HTMLDivElement>(null);
  const finish = () => {
    onDone(text.trim());
    focusBox(messageBox);
  };
  useOutsideClick(box, () => (text.trim() === quote.comment ? onClose() : onDone(text.trim())));
  return (
    <Floating at={at} boxRef={box} className="commentbox" label="Comment on the quote">
      <p className="quoted">{quote.text}</p>
      <textarea
        aria-label="Your comment"
        placeholder="Add a comment, or leave this blank"
        maxLength={4000}
        rows={2}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            finish();
          }
        }}
      />
      <div className="actions end">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button primary" onClick={finish}>
          {label}
        </button>
      </div>
    </Floating>
  );
}

function Floating({
  at,
  boxRef,
  className,
  label,
  children,
}: {
  at: Spot;
  boxRef: RefObject<HTMLDivElement | null>;
  className: string;
  label: string;
  children: ReactNode;
}) {
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  useLayoutEffect(() => {
    const r = boxRef.current?.getBoundingClientRect();
    if (r)
      setPlace({
        left: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)),
        top: at.y - r.height - 8 >= 8 ? at.y - r.height - 8 : at.y + 28,
      });
  }, [at.x, at.y, boxRef]);
  return createPortal(
    <div
      ref={boxRef}
      className={`floating ${className}`}
      style={place}
      role="dialog"
      aria-label={label}
      onPointerDown={(e) => {
        if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

export function Quotes({ quotes }: { quotes: Quote[] | undefined }) {
  const name = useName();
  return quotes?.map((q, i) => (
    <figure key={i} className="quote">
      <blockquote title={q.text}>
        <span className="from">{q.from === "you" ? "You" : name(q.from)}</span>
        {q.text}
      </blockquote>
      {q.comment && <figcaption>{q.comment}</figcaption>}
    </figure>
  ));
}
