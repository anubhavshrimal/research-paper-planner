import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Message } from "../../../model.ts";
import { useName } from "../context.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { Markdown } from "../ui/Markdown.tsx";
import { Folded } from "./Folded.tsx";

export function Asked({ asks, after }: { asks: Message[]; after: Message | undefined }) {
  const name = useName();
  const [big, setBig] = useState(false);
  const same = asks.length > 1 && asks.every((a) => a.text === asks[0]?.text);
  const boxes = (tall: boolean) => asks.map((a) => <Reply key={a.id} m={a} tall={tall} withQuestion={!same} />);
  return (
    <div className="asked">
      {same && (
        <div className="handed">
          <span className="from">
            {name(asks[0]?.from ?? "")} to {asks.map((a) => name(a.ask?.to ?? "")).join(" and ")}
          </span>
          <div data-from={asks[0]?.from}>
            <Folded text={asks[0]?.text ?? ""} />
          </div>
        </div>
      )}
      <div className="boxes">{boxes(false)}</div>
      <button className="link small" onClick={() => setBig(true)}>
        {asks.length > 1 ? "Compare in a bigger view" : "Open in a bigger view"}
      </button>
      {big && (
        <Dialog title={asks.map((a) => name(a.ask?.to ?? "")).join(", ")} wide onClose={() => setBig(false)}>
          <div className="boxes tall">
            {boxes(true)}
            {after && (
              <section className="reply">
                <header>
                  <b>{name(after.from)}</b>
                </header>
                <Scroll from={after.from} text={after.text} />
              </section>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
function Reply({ m, tall, withQuestion }: { m: Message; tall: boolean; withQuestion: boolean }) {
  const name = useName();
  const { ask } = m;
  if (!ask) return null;
  return (
    <section className={`reply ${m.status}`}>
      <header>
        <b>{name(ask.to)}</b>
        {m.status === "working" ? (
          <span className="pulse" />
        ) : (
          m.status !== "done" && (
            <span className="badtext small">{m.status === "stopped" ? "stopped" : "could not answer"}</span>
          )
        )}
      </header>
      <Scroll
        from={ask.to}
        text={ask.reply || (m.status === "working" ? "*Working on it…*" : "*No reply at this point.*")}
        before={
          withQuestion || tall ? (
            <details className="small">
              <summary className="muted">What {name(m.from)} asked</summary>
              <Markdown text={m.text} />
            </details>
          ) : undefined
        }
      />
    </section>
  );
}
function Scroll({ from, text, before }: { from: string; text: string; before?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <div className="scrolls" ref={box} tabIndex={0}>
      {before}
      <div data-from={from}>
        <Markdown text={text} />
      </div>
    </div>
  );
}
