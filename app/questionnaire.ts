import "../shared/questions.js";
import "../shared/venues.js";
import "../shared/paper-file.js";
import type { Part, Question, Venue } from "./model.ts";

interface PaperFile {
  title: string;
  venue?: string;
  answers: Record<string, string>;
}
interface SharedData {
  RPP_QUESTIONS: Part[];
  RPP_VENUES: Record<string, Venue>;
  RPP_PAPER_FILE: {
    fileName(paper: { title: string }, end: string): string;
    write(paper: PaperFile): { paperTitle: string; venue: string; answers: Record<string, string> };
    read(data: unknown): PaperFile | undefined;
  };
}
const shared = globalThis as unknown as SharedData;

export const PARTS = shared.RPP_QUESTIONS;
export const VENUES = shared.RPP_VENUES;
export const paperFile = shared.RPP_PAPER_FILE;

const GROUPS = PARTS.flatMap((part) => part.groups);
export const QUESTIONS: Question[] = GROUPS.flatMap((group) => group.questions);

export const findQuestion = (id: string) => QUESTIONS.find((q) => q.id === id);
export const numberOf = (questionId: string) => questionId.slice(1).replace("_", ".");
export const letterOf = (groupTitle: string) =>
  String.fromCharCode(65 + GROUPS.findIndex((g) => g.title === groupTitle));
export const withoutHint = (question: string) => question.replace(/\s*\([^)]*\)\s*$/, "");
export const venueName = (venue: string) => VENUES[venue]?.name ?? venue;
