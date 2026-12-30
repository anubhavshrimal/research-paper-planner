import { readFileSync } from "node:fs";
import { z } from "zod";
import type { HarnessId, Project, Role, RoleKind, Settings } from "../../model.ts";
import { HARNESS_IDS, ROLE_ID, ROLE_KINDS } from "../../model.ts";
import { VENUES, venueName } from "../../questionnaire.ts";
import { UserError } from "../errors.ts";
import { cleanRules, rulesFor } from "../paper/guides.ts";

const read = (name: string) => readFileSync(new URL(`../../instructions/${name}.md`, import.meta.url), "utf8").trim();
const INSTRUCTIONS = Object.fromEntries(["base", ...ROLE_KINDS].map((k) => [k, read(k)])) as Record<
  "base" | RoleKind,
  string
>;

export const WEB: RoleKind[] = ["explorer", "citations"];

export function defaultTeam(installed: HarnessId[]): Role[] {
  const [first = "claude", second = first] = installed;
  const role = (id: string, kind: RoleKind, name: string, harness: HarnessId): Role => ({
    id,
    kind,
    name,
    harness,
    model: "",
    effort: "",
    instructions: "",
  });
  return [
    role("moderator", "moderator", "Moderator", first),
    role("advisor-1", "advisor", "Advisor 1", first),
    role("advisor-2", "advisor", "Advisor 2", second),
    role("explorer", "explorer", "Literature explorer", second),
    role("citations", "citations", "Citation expert", first),
    role("writer", "writer", "Writer", first),
    role("reviewer-1", "reviewer", "Reviewer 1", first),
    role("reviewer-2", "reviewer", "Reviewer 2", second),
  ];
}

export function checkModel(model: string, effort: string) {
  if (/^-|\s/.test(model) || !/^[a-z]*$/.test(effort)) throw new UserError("That model or effort is not valid.");
}

const text = (max: number) =>
  z
    .string()
    .catch("")
    .transform((t) => t.slice(0, max));
const line = (max: number) => text(max).transform((t) => t.trim());
const ROLE = z.object({
  id: z.string().regex(ROLE_ID),
  kind: z.enum(ROLE_KINDS),
  name: line(60),
  harness: z.enum(HARNESS_IDS),
  model: line(200),
  effort: line(20),
  instructions: text(20_000),
});
const RULES = z.unknown().transform(cleanRules);
const SETTINGS = z.object({
  team: z
    .array(ROLE)
    .max(20)
    .refine((team) => new Set(team.map((r) => r.id)).size === team.length),
  rules: z.object({ every: RULES, venues: z.record(z.string(), RULES).catch({}) }).catch({ every: {}, venues: {} }),
  favourites: z.array(z.unknown()).transform((all) => all.filter((f) => typeof f === "string").slice(0, 50)),
});

export function checkSettings(input: unknown): Settings {
  const { data } = SETTINGS.safeParse(input);
  if (!data) throw new UserError("Those settings are not valid.");
  const { rules, favourites } = data;
  const team = data.team.map((r): Role => ({ ...r, name: r.name || r.id }));
  for (const { model, effort } of team) checkModel(model, effort);
  for (const kind of ["moderator", "explorer", "citations", "writer"] as const)
    if (team.filter((r) => r.kind === kind).length !== 1) throw new UserError(`The team needs exactly one ${kind}.`);
  for (const kind of ["advisor", "reviewer"] as const)
    if (!team.some((r) => r.kind === kind)) throw new UserError(`The team needs at least one ${kind}.`);
  const venues = Object.entries(rules.venues).filter(([v, r]) => Object.hasOwn(VENUES, v) && Object.keys(r).length);
  return { team, rules: { every: rules.every, venues: Object.fromEntries(venues) }, favourites };
}

export function systemPrompt(role: Role, settings: Settings, project: Project) {
  const blind = role.kind === "reviewer";
  const others = settings.team
    .filter((r) => r.id !== role.id && r.kind !== "reviewer")
    .map((r) => `- ${r.id}: ${r.name}`)
    .join("\n");
  const general = rulesFor("general", project, settings)
    .flatMap(({ rule }) => rule || [])
    .join("\n");
  return [
    blind ? "" : INSTRUCTIONS.base,
    INSTRUCTIONS[role.kind],
    `The target venue is ${venueName(project.venue)}.`,
    role.kind === "moderator" && `Your teammates:\n${others}`,
    !blind && general && `The author's rules. Where two clash, the later one wins:\n${general}`,
    role.instructions.trim() && `Extra instructions from the author for you:\n${role.instructions.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
