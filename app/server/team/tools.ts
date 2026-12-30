import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { z } from "zod";
import type { BuildResult, Project, Proposal, Role } from "../../model.ts";
import { BUILD_LOG, BUILT_PDF, LATEX_NAMES, openProposals } from "../../model.ts";
import { findQuestion, QUESTIONS } from "../../questionnaire.ts";
import { newId, now, slug } from "../disk.ts";
import { UserError } from "../errors.ts";
import { checkPaper } from "../paper/checks.ts";
import { addReference, bibKeys, SOURCES, searchPapers } from "../paper/literature.ts";
import type { Store } from "../paper/store.ts";

export interface ToolContext {
  store: Store;
  projectId: string;
  threadId: string;
  turn: string;
  role: Role;
  ask(to: string, message: string, background: boolean): Promise<string>;
  showProposal(proposalId: string): void;
  show(file: { path: string; title: string; height: number }): void;
  build(): Promise<BuildResult>;
  projectChanged(): void;
}

const MAX_PROPOSALS = 300;

export interface Tool {
  name: string;
  description: string;
  schema: z.ZodRawShape;
  readOnly: boolean;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}

const define = <S extends z.ZodRawShape>(
  name: string,
  description: string,
  readOnly: boolean,
  schema: S,
  run: (args: z.infer<z.ZodObject<S>>, ctx: ToolContext) => Promise<string>,
): Tool => ({ name, description, readOnly, schema, run: (args, ctx) => run(z.object(schema).parse(args), ctx) });

const paperDir = (ctx: ToolContext) => join(ctx.store.dir(ctx.projectId), "paper");
const bibPath = (ctx: ToolContext) => join(paperDir(ctx), "references.bib");

const waitingHere = (project: Project, questionId: string, { threadId }: ToolContext) =>
  openProposals(project, questionId).filter((p) => p.threadId === threadId);

const askTeammate = define(
  "ask_teammate",
  "Send a message to one teammate and get the reply. They keep their own conversation but see only what you send and the project files. Call it several times in one step to ask teammates in parallel.",
  true,
  {
    teammate: z.string().describe("The teammate's id"),
    message: z.string().min(1),
    background: z
      .boolean()
      .default(false)
      .describe("True for long work, such as a deep search. You get the result later as a project update."),
  },
  (a, ctx) => ctx.ask(a.teammate, a.message, a.background),
);

const getQuestions = define(
  "get_questions",
  "The questionnaire: every question with its id, the guidance if asked for, the accepted answer and any suggestion still waiting.",
  true,
  { ids: z.array(z.string()).optional().describe("Only these questions"), guidance: z.boolean().default(false) },
  async (a, ctx) => {
    const p = ctx.store.get(ctx.projectId);
    return QUESTIONS.filter((q) => !a.ids || a.ids.includes(q.id))
      .map((q) => {
        const [waiting] = waitingHere(p, q.id, ctx);
        return [
          `${q.id}: ${q.text}`,
          a.guidance &&
            `  Guidance: ${q.guide
              .replace(/<[^>]+>/g, " ")
              .replace(/\s+/g, " ")
              .trim()}`,
          `  Answer: ${p.answers[q.id]?.text.trim() || "(open)"}`,
          waiting && `  Waiting for the author: ${waiting.text}`,
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n");
  },
);

const proposeAnswer = define(
  "propose_answer",
  "Suggest wording for one questionnaire answer. The author sees your options as a list and picks one, edits it or rejects them all. A new suggestion replaces one from this conversation that is still waiting.",
  false,
  {
    question_id: z.string(),
    text: z
      .string()
      .min(1)
      .describe("The wording you recommend. For a question that wants several answers, your first choice"),
    reason: z.string().default("").describe("One or two sentences: why this wording, or which file it came from"),
    alternatives: z
      .array(
        z.object({
          text: z.string().min(1),
          from: z.string().default("").describe("The id of the teammate it came from. Empty when it is yours"),
        }),
      )
      .max(8)
      .default([])
      .describe("Other full answers worth choosing, such as each advisor's own wording"),
    choose_several: z
      .boolean()
      .default(false)
      .describe("True when the author should keep several, such as titles or acronyms. Each option is then one item"),
  },
  async (a, ctx) => {
    if (!findQuestion(a.question_id))
      throw new UserError(`There is no question ${a.question_id}. Use get_questions for the ids.`);
    const project = ctx.store.get(ctx.projectId);
    const replaced = waitingHere(project, a.question_id, ctx);
    const others = a.alternatives.filter((o) => o.text !== a.text);
    const proposal: Proposal = {
      id: newId(),
      questionId: a.question_id,
      text: a.text,
      reason: a.reason,
      options: [{ from: "", text: a.text }, ...others].map((o) => ({ from: o.from || ctx.role.id, text: o.text })),
      many: a.choose_several,
      by: ctx.role.id,
      at: now(),
      status: "open",
      threadId: ctx.threadId,
      turn: ctx.turn,
    };
    project.proposals = [...project.proposals.filter((p) => !replaced.includes(p)).slice(-MAX_PROPOSALS), proposal];
    ctx.store.save(project);
    ctx.showProposal(proposal.id);
    return "Shown to the author. It counts only once they accept it.";
  },
);

const recordDecision = define(
  "record_decision",
  "Save a choice the author has clearly made, so that everyone respects it. Use their own words. An idea they are still weighing is not a decision.",
  false,
  {
    decision: z.string().min(1),
    reason: z.string().default(""),
    rejected: z.string().default("").describe("Options the author ruled out"),
  },
  async (a, ctx) => {
    const p = ctx.store.get(ctx.projectId);
    p.decisions.push({ text: a.decision, reason: a.reason, rejected: a.rejected, at: now() });
    ctx.store.save(
      p,
      `The author decided: "${a.decision}"${a.reason ? ` Why: ${a.reason}` : ""}${a.rejected ? ` Rejected: ${a.rejected}` : ""}`,
    );
    ctx.projectChanged();
    return "Saved.";
  },
);

const search = define(
  "search_papers",
  "Search OpenAlex, Semantic Scholar and arXiv for papers. Returns real records with DOI or arXiv ids and abstracts.",
  true,
  {
    query: z.string().min(2),
    sources: z.array(z.enum(SOURCES)).default([...SOURCES]),
    limit: z.number().int().min(1).max(25).default(8),
    from_year: z.number().int().optional(),
  },
  async (a) => {
    const { papers, failed } = await searchPapers(a.query, a.sources, a.limit, a.from_year);
    const list = papers.map((p) => {
      const authors = `${p.authors.slice(0, 4).join(", ")}${p.authors.length > 4 ? " et al." : ""}`;
      const id = p.doi || (p.arxiv ? `arXiv:${p.arxiv}` : "none");
      return [
        `- ${p.title} (${p.year ?? "no year"}). ${authors}. ${p.venue}`,
        `id: ${id} | cited by ${p.citations ?? "?"} | ${p.url} | found in ${p.sources.join(", ")}`,
        p.abstract.slice(0, 900) || "No abstract available.",
      ].join("\n  ");
    });
    return [
      list.join("\n") || "Nothing found. Try other words.",
      failed.length && `Some sources did not answer: ${failed.join("; ")}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  },
);

const reference = define(
  "add_reference",
  "Add one paper to references.bib from its official record. Returns the citation key to use.",
  false,
  { id: z.string().describe("A DOI or an arXiv id, from search_papers") },
  async (a, ctx) => {
    const r = await addReference(ctx.store.writePath(ctx.projectId, "paper/references.bib"), a.id);
    ctx.projectChanged();
    return `${r.added ? "Added" : "Already there"}. Cite it as \\cite{${r.key}}.\n${r.entry}`;
  },
);

const check = define(
  "check_paper",
  "Exact checks on the paper: citations, references, figure files, placeholders.",
  true,
  {},
  async (_a, ctx) => {
    const found = checkPaper(paperDir(ctx));
    const keys = existsSync(bibPath(ctx)) ? bibKeys(readFileSync(bibPath(ctx), "utf8")).length : 0;
    return `${keys} references.\n${found.map((c) => `${c.level}: ${c.text}`).join("\n") || "No problems found."}`;
  },
);

const buildPdf = define(
  "build_pdf",
  `Build the paper as ${BUILT_PDF}, the way the author's Build button does. Returns the page count, or the errors with file and line. Run it again after each fix.`,
  true,
  {},
  async (_a, ctx) => {
    const { status, engine, pages, problems } = await ctx.build();
    if (status === "stopped") return "The build was stopped.";
    if (status === "done")
      return [
        `Built [the PDF](${BUILT_PDF}) with ${engine ? LATEX_NAMES[engine] : "LaTeX"}.`,
        pages && `It has ${pages} ${pages === 1 ? "page" : "pages"}.`,
        engine === "tectonic" && "Tectonic's page count can differ from Overleaf's.",
      ]
        .filter(Boolean)
        .join(" ");
    const list = problems.map((p) => `- ${p.file ? `${p.file}:${p.line}: ` : ""}${p.text}`).join("\n");
    return `The PDF was not built:\n${list}${engine ? `\nThe whole log is ${BUILD_LOG}.` : ""}`;
  },
);

const NO_SCRIPTS =
  "Pages are static here: scripts do not run. Draw the chart or diagram as inline SVG or with CSS, and use <details> for parts that open.";

const PAGE_ADVICE = `${NO_SCRIPTS} The page is self-contained: inline <style>, images as data: URIs, nothing from other files or sites. It sits on the chat's background, about 728px wide and 360px on phones: no page background, outer card, border or title banner, and fluid widths. Put wide tables in an overflow-x:auto box. Let the content set the height, without vh. Use system-ui, and "color-scheme: light dark" with light-dark() colours.`;

function savePage(ctx: ToolContext, title: string, html: string) {
  const path = `notes/shown/${slug(title, "page")}-${newId().slice(0, 4)}.html`;
  ctx.store.write(ctx.projectId, path, html);
  return ctx.store.filePath(ctx.projectId, path);
}

const show = define(
  "show",
  `Show a finished figure, table, PDF or HTML page (chart, diagram, mockup) to the author, right in the chat. Give the path of a file in the project, or a whole HTML page. Do not announce it, and do not describe in your reply what it already shows. ${PAGE_ADVICE}`,
  true,
  {
    title: z.string().min(1).max(120),
    path: z.string().optional().describe("A file in library/, notes/ or paper/"),
    html: z.string().max(500_000).optional().describe("A whole HTML page. The app saves it in notes/shown/"),
    height: z.number().int().min(80).max(1200).default(420).describe("Height of the content in pixels"),
  },
  async (a, ctx) => {
    if (Boolean(a.path) === Boolean(a.html)) throw new UserError("Give either path or html.");
    let file = a.path && ctx.store.filePath(ctx.projectId, a.path);
    const html = a.html ?? (file && /\.html?$/i.test(file) ? readFileSync(file, "utf8") : "");
    if (/<script\b/i.test(html)) throw new UserError(NO_SCRIPTS);
    file ||= savePage(ctx, a.title, html);
    const path = relative(realpathSync(ctx.store.dir(ctx.projectId)), file)
      .split(sep)
      .join("/");
    ctx.show({ path, title: a.title, height: a.height });
    return `Shown to the author. It is ${path}.`;
  },
);

const BY_KIND: Record<Role["kind"], Tool[]> = {
  moderator: [askTeammate, getQuestions, proposeAnswer, recordDecision, check, show],
  advisor: [show],
  explorer: [search, reference, show],
  citations: [getQuestions, search, reference, show],
  writer: [getQuestions, search, reference, check, buildPdf, show],
  reviewer: [],
};
export const toolsFor = (role: Role) => BY_KIND[role.kind];

export async function runTool(
  tool: Tool,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  try {
    return { content: [{ type: "text", text: await tool.run(args, ctx) }] };
  } catch (error) {
    const text = error instanceof z.ZodError ? z.prettifyError(error) : (error as Error).message;
    return { content: [{ type: "text", text }], isError: true };
  }
}
