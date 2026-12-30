export const SHOTS = [
  { id: "01-questions", seconds: 5 },
  { id: "02-advisors", seconds: 8 },
  { id: "03-answer", seconds: 5 },
  { id: "04-model", seconds: 5 },
  { id: "05-draft", seconds: 6 },
  { id: "06-pdf", seconds: 12 },
  { id: "07-review", seconds: 7 },
  { id: "08-team", seconds: 5 },
] as const;
export type ShotId = (typeof SHOTS)[number]["id"];
