import type { Proposal, ProposalChoice, Task, Thread } from "../../../model.ts";
import { replace } from "../changed.ts";
import type { AppContext } from "../context.ts";
import type { Draft, Message, Picks } from "../drafts.ts";
import { hasMessage, refOf } from "../drafts.ts";

type Act = AppContext["act"];

export const noPicks: Picks = { chosen: [], edits: {} };

export const pickedText = (p: Proposal, picks: Picks) =>
  p.options
    .map((o, i) => (picks.chosen.includes(i) ? (picks.edits[i] ?? o.text).trim() : ""))
    .filter(Boolean)
    .join("\n");
export const toggle = (p: Proposal, picks: Picks, i: number): Picks => ({
  ...picks,
  chosen: picks.chosen.includes(i) ? picks.chosen.filter((x) => x !== i) : p.many ? [...picks.chosen, i] : [i],
});

export async function decide(act: Act, id: string, choice: ProposalChoice, submission?: string) {
  const send = (sent: ProposalChoice) =>
    act<{ threadId: string; other?: string }>("POST", `proposals/${id}`, sent, submission);
  if (choice.action !== "accept") return send(choice);
  return (await replace("Your answer", choice.base ?? "", (base) => send({ ...choice, base }))) || undefined;
}

export interface Answering {
  /** `refOf` a suggestion that can be gone by now, or "" for the moderator in general. */
  about: string;
  /** The open suggestion that the text is about. */
  topic?: Proposal;
  /** The suggestion that Send answers. */
  proposal?: Proposal;
  picks: Picks;
  /** The text goes along. Otherwise it is about something else, and stays. */
  isNote: boolean;
}
/** A pick on the suggestion on screen goes first. Otherwise Send answers what the text is about. */
export function answeringFor(
  draft: Draft,
  job: Task | undefined,
  onScreen: Proposal | undefined,
  proposals: Proposal[],
): Answering {
  const picksOf = (p: Proposal | undefined) => (p && draft.picks?.[refOf(p)]) ?? noPicks;
  const about = draft.about ?? (hasMessage(draft) || !onScreen ? "" : refOf(onScreen));
  const topic = proposals.find((p) => p.status === "open" && refOf(p) === about);
  const proposal = job ? undefined : picksOf(onScreen).chosen.length ? onScreen : topic;
  return { about, topic, proposal, picks: picksOf(proposal), isNote: proposal === topic };
}

interface Outgoing {
  used: Partial<Message>;
  send(submission: string): Promise<unknown>;
}
export function outgoing(
  act: Act,
  { thread, roleId, job }: { thread: Thread; roleId: string; job: Task | undefined },
  draft: Draft,
  { proposal, picks, isNote }: Answering,
  savedAnswer: string,
): Outgoing | undefined {
  const text = draft.text.trim();
  const { added, quotes, task, about } = draft;
  const post = (path: string, body: object) => (submission: string) =>
    act("POST", `threads/${thread.id}/${path}`, body, submission);
  if (job && task) {
    if (job.role === "reviewer" || !isNote)
      return { send: post(`tasks/${job.id}`, { questions: task.questions }), used: { task } };
    return {
      send: post(`tasks/${job.id}`, { note: text, questions: task.questions, added, quotes }),
      used: { text, added, quotes, task, about },
    };
  }
  if (proposal && picks.chosen.length) {
    const chosen = pickedText(proposal, picks);
    if (!chosen) return undefined;
    const choice: ProposalChoice = { action: "accept", text: chosen, base: picks.base ?? savedAnswer };
    if (!isNote) return { send: (id) => decide(act, proposal.id, choice, id), used: {} };
    return {
      send: (id) => decide(act, proposal.id, { ...choice, note: text, quotes }, id),
      used: { text, quotes, about },
    };
  }
  if (!text && !quotes.length) return undefined;
  const message = { text, added, quotes };
  const used = { ...message, about };
  if (proposal) return { send: (id) => decide(act, proposal.id, { action: "reply", ...message }, id), used };
  return { send: post(`messages/${roleId}`, message), used };
}
