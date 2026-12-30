import { useEffect, useRef, useState } from "react";
import { useApp } from "./context.ts";
import { Dialog } from "./ui/Dialog.tsx";

export function PolicyDialog() {
  const { state } = useApp();
  if (!state.policyAsked) return null;
  return (
    <Policy key={`${state.policyAsked} ${state.project.venue}`} asked={state.policyAsked} venue={state.project.venue} />
  );
}

function Policy({ asked, venue }: { asked: string; venue: string }) {
  const { act } = useApp();
  const [isReviewed, setReviewed] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // Enter or a click meant for the page behind must not answer this.
  useEffect(() => box.current?.focus(), []);
  const answer = (isConfirmed: boolean) => void act("POST", "policy", { asked, venue, isConfirmed });
  return (
    <Dialog title="Review the AI guidelines first" onClose={() => answer(false)}>
      <p>
        AI is about to write or build your paper. Conferences and journals have their own rules for generative AI. Some
        limit what it may write, and many ask you to disclose it.
      </p>
      <p>
        As the owner of this paper, review the current guidelines of the place where you will submit it. You are
        responsible for everything in the paper, including what AI writes.
      </p>
      <label className="agree">
        <input ref={box} type="checkbox" checked={isReviewed} onChange={(e) => setReviewed(e.target.checked)} />
        <span>I have reviewed the guidelines on generative AI, and I will follow them.</span>
      </label>
      <div className="actions">
        <button className="button primary" disabled={!isReviewed} onClick={() => answer(true)}>
          Continue
        </button>
        <button className="button" onClick={() => answer(false)}>
          Not now
        </button>
      </div>
    </Dialog>
  );
}
