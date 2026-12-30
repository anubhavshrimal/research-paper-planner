import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GuideInfo, Project, RuleChange, Rules, Settings } from "../../model.ts";
import { VENUES, venueName } from "../../questionnaire.ts";
import { checkBase } from "../errors.ts";
import type { Store } from "./store.ts";

const HERE = new URL("../../guides", import.meta.url).pathname;
const GUIDES = [
  ["general", "General writing", "writing.md"],
  ["abstract", "Abstract", "sections/abstract.md"],
  ["introduction", "Introduction", "sections/introduction.md"],
  ["related", "Related work", "sections/related_work.md"],
  ["method", "Method", "sections/methodology.md"],
  ["experiments", "Experiments", "sections/experiments.md"],
  ["discussion", "Discussion", "sections/discussion.md"],
  ["conclusion", "Conclusion", "sections/conclusion.md"],
  ["venue", "Venue", "venue.md"],
  ["check", "Writing check", "writing-check.md"],
] as const;
const MARK = "<!-- Written by the app. To change it, use the Guides page. -->";

export function venueText(venue: string) {
  const v = VENUES[venue];
  if (!v) return "";
  const list = (title: string, items: string[]) =>
    items.length ? `\n## ${title}\n${items.map((i) => `- ${i}`).join("\n")}\n` : "";
  return [
    `# ${v.name}\n\nPage limit: ${v.pages} (check the current call for papers). Columns: ${v.columns}.\n\n${v.culture}\n`,
    list("Review criteria", v.criteria),
    list("What stands out", v.standsOut),
    list("Common reasons for rejection", v.rejections),
    list("Writing tips", v.tips),
  ].join("");
}
const builtIn = (id: string, file: string, venue: string) =>
  id === "venue" ? venueText(venue) : readFileSync(join(HERE, file), "utf8");

export const guideInfo = (venue: string): GuideInfo[] =>
  GUIDES.map(([id, title, file]) => ({ id, title, builtIn: builtIn(id, file, venue) }));

export function cleanRules(input: unknown): Rules {
  const out: Rules = {};
  for (const [id] of GUIDES) {
    const text = (input as Record<string, unknown> | undefined)?.[id];
    if (typeof text === "string" && text.trim()) out[id] = text.slice(0, 20_000);
  }
  return out;
}

export function changeRule(rules: Rules, { guide, text, base }: RuleChange) {
  checkBase(rules[guide] ?? "", base, text);
  return cleanRules({ ...rules, [guide]: text });
}

/** From the most general to the most specific. */
export const rulesFor = (id: string, project: Project, { rules }: Settings) => [
  { where: "For every paper", rule: rules.every[id]?.trim() },
  { where: `For every ${venueName(project.venue)} paper`, rule: rules.venues[project.venue]?.[id]?.trim() },
  { where: "For this paper", rule: project.rules[id]?.trim() },
];

function rulesSection(id: string, project: Project, settings: Settings) {
  const levels = rulesFor(id, project, settings).flatMap(({ where, rule }) => (rule ? [`## ${where}\n${rule}`] : []));
  if (!levels.length) return "";
  return `\n\n# The author's rules\n\nThese win over the text above. Where two of them clash, the later one wins.\n\n${levels.join("\n\n")}`;
}

export function writeGuides(store: Store, project: Project, settings: Settings) {
  for (const [id, , file] of GUIDES) {
    const path = join(store.dir(project.id), "guides", file);
    const text = `${MARK}\n${builtIn(id, file, project.venue).trim()}${rulesSection(id, project, settings)}\n`;
    if (!existsSync(path) || readFileSync(path, "utf8") !== text) store.write(project.id, `guides/${file}`, text);
  }
}
