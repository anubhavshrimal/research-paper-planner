import type { Decision, Project, Question } from "../../model.ts";
import { PARTS, QUESTIONS, venueName } from "../../questionnaire.ts";

function decisionLines(d: Decision) {
  return [`- ${d.text}`, d.reason && `  - Why: ${d.reason}`, d.rejected && `  - Rejected: ${d.rejected}`]
    .filter(Boolean)
    .join("\n");
}

export function storyMarkdown(project: Project) {
  const answer = (q: Question) => project.answers[q.id]?.text.trim();
  const open = QUESTIONS.filter((q) => !answer(q));
  const sections = [
    `# ${project.title}`,
    `Venue: ${venueName(project.venue)} (see guides/venue.md)`,
    "This file is written by the app from what the author has accepted. Do not edit it.",
  ];
  if (project.decisions.length) sections.push(`## Decisions\n${project.decisions.map(decisionLines).join("\n")}`);
  for (const part of PARTS) {
    const groups = part.groups.filter((g) => g.questions.some(answer));
    if (!groups.length) continue;
    sections.push(`## ${part.title}`);
    for (const group of groups) {
      sections.push(`### ${group.title}`);
      for (const q of group.questions.filter(answer)) sections.push(`**${q.id}: ${q.text}**\n\n${answer(q)}`);
    }
  }
  if (open.length) sections.push(`## Not answered yet\n${open.map((q) => `- ${q.id}: ${q.text}`).join("\n")}`);
  return `${sections.join("\n\n")}\n`;
}
