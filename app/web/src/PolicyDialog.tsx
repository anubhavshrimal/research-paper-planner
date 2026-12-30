import { useEffect, useRef, useState } from "react";
import { VENUES } from "../../questionnaire.ts";
import { useApp } from "./context.ts";
import { Dialog } from "./ui/Dialog.tsx";

export function PolicyDialog() {
  const { state } = useApp();
  if (!state.isPolicyAsked) return null;
  return <Policy key={state.project.venue} venueId={state.project.venue} />;
}

function Policy({ venueId }: { venueId: string }) {
  const { act } = useApp();
  const [isRead, setRead] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // Enter or a click meant for the page behind must not answer this.
  useEffect(() => box.current?.focus(), []);
  const venue = VENUES[venueId];
  const isPreprint = venueId === "arxiv";
  const name = isPreprint ? "arXiv" : (venue?.name ?? venueId);
  const answer = (isConfirmed: boolean) => void act("POST", "policy", { venue: venueId, isConfirmed });
  return (
    <Dialog title={`Check the AI policy of ${name}`} onClose={() => answer(false)}>
      <p>
        AI is about to write or build your paper. Not every venue accepts a paper that AI wrote, and many ask you to say
        how you used it.
      </p>
      {venue && (
        <p>
          <a href={venue.aiPolicy.url} target="_blank" rel="noreferrer">
            {venue.aiPolicy.name}
          </a>
        </p>
      )}
      <p className="muted small">
        {isPreprint
          ? "If you will also submit to a conference or journal, read its policy too."
          : "Policies change. If this one is not for the year you submit, find the one that is."}{" "}
        You are responsible for everything in the paper, also for what AI wrote.
      </p>
      <label className="agree">
        <input ref={box} type="checkbox" checked={isRead} onChange={(e) => setRead(e.target.checked)} />
        <span>I have read the AI policy that applies to this paper, and I will follow it.</span>
      </label>
      <div className="actions">
        <button className="button primary" disabled={!isRead} onClick={() => answer(true)}>
          Continue
        </button>
        <button className="button" onClick={() => answer(false)}>
          Not now
        </button>
      </div>
    </Dialog>
  );
}
