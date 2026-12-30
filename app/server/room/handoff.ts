import type { Message, Project, Quote } from "../../model.ts";

const HANDOFF_LIMIT = 64_000;
const STATUS_NOTES: Record<Message["status"], string> = {
  working: "",
  done: "",
  stopped: " (stopped before the end)",
  error: " (error)",
};

export const quoted = (quotes: Quote[], name: (id: string) => string) =>
  quotes
    .map(
      (q, i) =>
        `${i + 1}. ${q.from === "you" ? "The author" : name(q.from)} wrote:\n${q.text.replace(/^/gm, "> ")}${q.comment.trim() ? `\nThe author's comment: ${q.comment.trim()}` : ""}`,
    )
    .join("\n\n");

function line(m: Message, project: Project, name: (id: string) => string) {
  if (m.ask)
    return `${name(m.from)} asked ${name(m.ask.to)}: ${m.text}\n\n${name(m.ask.to)} replied: ${m.ask.reply || "(no reply)"}`;
  if (m.show) return `${name(m.from)} showed the author ${m.show.path} (${m.show.title})`;
  if (m.proposalId) {
    const p = project.proposals.find((x) => x.id === m.proposalId);
    return p
      ? `${name(m.from)} suggested an answer to ${p.questionId} (${p.status === "open" ? "the author has not decided" : p.status}): ${p.text}`
      : "";
  }
  const marked = m.quotes?.length ? `(about these passages)\n${quoted(m.quotes, name)}\n\n` : "";
  if (!`${marked}${m.text}`.trim()) return "";
  return `${m.from === "you" ? "Author" : name(m.from)}${STATUS_NOTES[m.status]}: ${marked}${m.text}`;
}

export function handoff(messages: Message[], project: Project, name: (id: string) => string, limit = HANDOFF_LIMIT) {
  const items = messages.map((m) => ({ text: line(m, project, name), you: m.from === "you" })).filter((i) => i.text);
  const first = items.findIndex((i) => i.you);
  const last = items.findLastIndex((i) => i.you);
  const order = [...new Set([last, first, items.length - 1, ...items.map((_, i) => items.length - 1 - i)])].filter(
    (i) => i >= 0,
  );
  const kept = new Set<number>();
  let size = 0;
  for (const i of order) {
    const length = items[i]?.text.length ?? 0;
    if (size + length > limit) continue;
    kept.add(i);
    size += length;
  }
  const left = items.length - kept.size;
  return [
    left ? `(${left} ${left === 1 ? "message was" : "messages were"} left out because of length.)` : "",
    ...items.filter((_, i) => kept.has(i)).map((i) => i.text),
  ]
    .filter(Boolean)
    .join("\n\n");
}
