import type { Task } from "../../model.ts";
import { findQuestion, numberOf } from "../../questionnaire.ts";
import { UserError } from "../errors.ts";
import { shorten } from "../room/text.ts";

export const TASKS: Task[] = [
  {
    id: "read",
    group: "Story",
    title: "Read my material",
    about: "Reads your library, says what it understood, and drafts answers for you to check.",
    role: "moderator",
    prompt:
      "Read everything in library/ first. Then tell me briefly what you understood, what conflicts, and what is missing. Propose answers to every questionnaire question the material supports, using my wording where possible, and say in each reason which file it came from. Do not propose answers the material does not support. End with your first question for me.",
  },
  {
    id: "brainstorm",
    group: "Story",
    title: "Continue the questionnaire",
    about: "Picks the most useful open question and brings in the advisors.",
    role: "moderator",
    prompt:
      "Look at which questions are still open and which answers are weak. Pick the one that matters most now, ask the advisors for their independent views, and take me through it.",
  },
  {
    id: "titles",
    group: "Story",
    title: "Titles and acronyms",
    about: "Brainstorms short, memorable names from your key insight.",
    role: "moderator",
    note: "Words or ideas to include",
    prompt:
      "Brainstorm titles and acronyms from my key insight. Ask the advisors for their own lists. Use Michael Black's approach: list the nouns and verbs that describe the method, then look for names that are pronounceable, meaningful and easy to search. Ask the citation expert whether the best names are already taken. Ask them to search the web for each name too, because models tend to suggest the same acronyms. Prefer an unusual name that nobody uses. Then propose answers for the title and acronym questions, with choose_several and every good name as its own option. In your reply, say in one line for each name why it works and whether someone already uses it.",
  },
  {
    id: "answers",
    group: "Story",
    title: "Draft these answers",
    about: "Drafts answers from your story, library and notes. The advisors check them.",
    role: "moderator",
    hidden: true,
    prompt:
      "Draft answers to the questions below from my accepted answers, library/ and notes/. Then send all the drafts to the advisors in one message each, and ask them to flag anything weak, unsupported or inconsistent. Improve the drafts and propose an answer to each question, with an advisor's own wording as an alternative where it is a real choice. Where a fact is missing, do not guess: list what you need from me at the end.",
  },
  {
    id: "discuss",
    group: "Story",
    title: "Discuss a question",
    about: "Works through one question with you.",
    role: "moderator",
    hidden: true,
    prompt:
      "Let's work on the question below. If I already answered it, tell me what is weak. Ask the advisors for their independent views, then propose an answer with their wordings as alternatives.",
  },
  {
    id: "experiments",
    group: "Story",
    title: "Which experiments do I need?",
    about: "Finds the claims a skeptical reviewer would question and what would settle them.",
    role: "moderator",
    prompt:
      "List my main claims and the evidence each one has now. Ask the advisors, as skeptical reviewers, which experiments, baselines or ablations are missing. Then give me a short ranked list: the claim, the experiment, the result that would support it, and the result that would sink it.",
  },
  {
    id: "research",
    group: "Literature",
    title: "Deep research",
    about: "Searches widely, adds real references and writes related-work notes.",
    role: "explorer",
    note: "What to focus on",
    prompt:
      "Do a deep literature search for this paper. Cover the problem, the approach, the closest rivals and the evaluation. Add the papers worth citing and save the themed notes in notes/related-work.md.",
  },
  {
    id: "verify",
    group: "Literature",
    title: "Verify my citations",
    about: "Checks that each reference is real and supports the claim it is cited for.",
    role: "citations",
    prompt:
      "Go through every citation in paper/ and in my questionnaire answers. For each, check that the reference is real with correct details, and that the paper supports the exact claim. List only the problems, most serious first, with the fix for each. End with how many you checked and how many you could only check from an abstract.",
  },
  {
    id: "outline",
    group: "Write",
    title: "Outline",
    about: "Plans the sections with a page budget for each.",
    role: "writer",
    prompt:
      "Write an outline in paper/outline.md. For each section give its point, the questionnaire answers and evidence it uses, the figures and tables, and a page budget that fits the venue. Tell me what is too thin to write yet.",
  },
  {
    id: "draft",
    group: "Write",
    title: "Draft the paper",
    about: "Writes every section from your accepted answers.",
    role: "writer",
    prompt:
      "Draft the full paper from my accepted answers, following paper/outline.md if it exists. Use placeholders for values you do not have.",
  },
  {
    id: "section",
    group: "Write",
    title: "Write or revise one part",
    about: "One section, the abstract, or a specific change.",
    role: "writer",
    note: "Which part, and what to change",
    prompt: "Write or revise the part of the paper described in my note. Leave the rest alone.",
  },
  {
    id: "venue",
    group: "Write",
    title: "Adapt to my venue",
    about: "Reworks emphasis, length and required sections. Change the venue in the sidebar first.",
    role: "writer",
    prompt:
      "I may have changed the target venue. Read guides/venue.md again and adapt the paper: emphasis, length, required sections and template. First copy the current paper/ to notes/before-venue-change/. Tell me what you changed and why.",
  },
  {
    id: "table",
    group: "Figures and tables",
    title: "Table from my data",
    about: "Turns a results file into a clean LaTeX table with a caption.",
    role: "writer",
    note: "Which file, and what to show",
    prompt:
      "Make a publication-ready LaTeX table from my data with booktabs. Read the values with code. Write a caption that states the takeaway, and reference the table in the text if the paper exists.",
  },
  {
    id: "plot",
    group: "Figures and tables",
    title: "Plot from my data",
    about: "Makes a figure with code that reads your results.",
    role: "writer",
    note: "Which file, and what to show",
    prompt:
      "Make a publication-ready plot from my data. Keep the script beside the figure. Use readable fonts at column width and colours that work for colour-blind readers. Look at the result and fix it before you show me. Write a caption that states the takeaway.",
  },
  {
    id: "diagram",
    group: "Figures and tables",
    title: "Method diagram",
    about: "Draws an editable diagram of your method or teaser figure.",
    role: "writer",
    note: "What it should show",
    prompt:
      "Draw a clear, editable diagram for the paper from my story. Keep it simple, with labels on the parts and arrows. Look at the rendered result for overlaps and bad arrows, and fix them. Write a caption.",
  },
  {
    id: "captions",
    group: "Figures and tables",
    title: "Improve captions",
    about: "Reads each figure and table and rewrites its caption.",
    role: "writer",
    prompt:
      "Look at every figure and table in the paper. Rewrite each caption so it states what is shown and the takeaway, and matches the actual content. Tell me about any that do not support what the text says.",
  },
  {
    id: "review",
    group: "Check",
    title: "Fresh review",
    about: "Reviewers who see only the paper judge how strong it is.",
    role: "reviewer",
    needsPaper: true,
    prompt: "Review the paper in this folder.",
  },
  {
    id: "judge",
    group: "Check",
    title: "Compare reviews with my view",
    about: "Reviewers judge the paper first. The moderator then compares that with your Final checks answers.",
    role: "moderator",
    needsPaper: true,
    prompt:
      "Fresh reviewers have just judged the paper without seeing my answers. Read their reports, listed at the end of this message, and my answers to q3_1 to q3_5. Compare the two in a short table: the question, what I expected, what the reviewers said. Then add your own view: does the story hold, what are its real limits, and what should I fix first? Say plainly what I missed.",
  },
  {
    id: "style",
    group: "Check",
    title: "Writing check",
    about: "Finds vague, overclaimed or machine-sounding writing.",
    role: "writer",
    prompt:
      "Check the paper against guides/writing-check.md. Do not change the files. List the problems worth fixing, grouped by section, with the exact text and a better version.",
  },
  {
    id: "compile",
    group: "Check",
    title: "Build the PDF and fix errors",
    about: "Builds the paper with the LaTeX on your computer and fixes what stops it.",
    role: "writer",
    prompt:
      "Build the PDF with build_pdf. If it reports errors, fix them in the LaTeX and build again until it works. Change only what the errors need, and do not remove content to make them go away. Then tell me what you fixed, the page count against the venue's limit, and any problem that still matters. If there is no LaTeX on this computer, say so and stop.",
  },
];

export function findTask(id: string) {
  const task = TASKS.find((t) => t.id === id);
  if (!task) throw new UserError("That task does not exist.");
  return task;
}

export interface Review {
  reviewer: string;
  report?: string;
  error?: string;
}

/** What the comparison reads. Older reports are about other drafts, so a missing one is named, not replaced. */
export function reviewList(reviews: Review[]) {
  const lines = reviews.map(({ reviewer, report, error }) =>
    report ? `- ${reviewer}: ${report}` : `- ${reviewer} did not finish: ${error}`,
  );
  const isPartial = reviews.some((r) => !r.report);
  return [
    "The reports to compare. Other files in notes/reviews/ may be about earlier drafts, so leave them out:",
    ...lines,
    ...(isPartial ? ["\nTell me whose review is missing."] : []),
  ].join("\n");
}

export function taskMessage(task: Task, questionIds: string[] = [], note = "") {
  const questions = questionIds.flatMap((id) => findQuestion(id) ?? []);
  const [first, second] = questions;
  const title = first && !second ? shorten(`${numberOf(first.id)} ${first.text}`) : task.title;
  return {
    text: [
      task.prompt,
      questions.length && `The questions:\n${questions.map((q) => `- ${q.id}: ${q.text}`).join("\n")}`,
      note && `My note: ${note}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    shown: [`**${title}**`, note].filter(Boolean).join("\n\n"),
  };
}
