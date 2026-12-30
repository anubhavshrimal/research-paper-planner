import { expect, type Locator } from "@playwright/test";
import { defaultTeam } from "../../server/team/team.ts";
import { useTool } from "../helpers.ts";
import { DemoAgent } from "./agents.ts";
import { middle, runFeature } from "./feature.ts";

const crop = { width: 704, height: 427 };
const question = "Which result should open the paper?";
const advisors = [
  {
    role: "advisor-1",
    agent: new DemoAgent("kiro"),
    lead: "Lead with quality.",
    evidence:
      "The big Transformer scored 28.4 BLEU on English-to-German. The best earlier ensemble scored 26.36 (Table 2).",
  },
  {
    role: "advisor-2",
    agent: new DemoAgent("codex"),
    lead: "Lead with cost.",
    evidence:
      "The base model beat single-model ConvS2S, 27.3 to 25.16 BLEU, using about a third of the training compute (Table 2).",
  },
];

async function bounds(element: Locator) {
  const box = await element.boundingBox();
  if (!box) throw Error("The advisor panel is missing from the recording.");
  return box;
}

await runFeature({
  id: "02-advisors",
  title: "Choose the opening",
  track: "WEBVTT\n\n00:00:00.000 --> 00:00:08.000\nTwo advisors answer using Kiro and Codex.\n",
  camera: { viewport: { width: 952, height: 820 }, crop, output: { width: 1056, height: 640 } },
  harnesses(store, moderator) {
    const team = defaultTeam(["claude", "codex", "kiro"]).map((role) => {
      const advisor = advisors.find((a) => a.role === role.id);
      return advisor ? { ...role, harness: advisor.agent.id, model: advisor.agent.model.id } : role;
    });
    store.writeSettings({ team, rules: { every: {}, venues: {} }, favourites: [] });
    return [moderator, ...advisors.map((a) => a.agent)];
  },
  async record({ page, agent, shot }) {
    const close = page.getByRole("button", { name: "Close the side panel", exact: true });
    if (await close.isVisible()) await close.click();
    await page.getByRole("button", { name: "Side by side", exact: true }).click();
    await page.getByRole("button", { name: "Moderator below", exact: true }).click();

    // Frame the whole advisor row, down to both model pickers.
    const row = page.locator(".prow").first();
    const divider = page.getByRole("separator", { name: "Resize the rows" });
    const start = await middle(divider);
    const initial = await bounds(row);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + crop.height - initial.height);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    const area = await bounds(row);
    expect(area.width).toBe(crop.width);
    expect(Math.abs(area.height - crop.height)).toBeLessThan(2);
    const focus = await middle(row);
    const pane = (index: number) => row.locator(".pane").nth(index);
    const checkFit = async (target: Locator) => {
      const box = await bounds(target);
      expect(box.x).toBeGreaterThanOrEqual(area.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(area.x + crop.width + 1);
      expect(box.y).toBeGreaterThanOrEqual(area.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(area.y + crop.height + 1);
    };
    const releases = advisors.map((advisor, index) => {
      const reply = Promise.withResolvers<string>();
      advisor.agent.script = (turn) => {
        expect(turn.model).toBe(advisor.agent.model.id);
        expect(turn.context.role.id).toBe(advisor.role);
        expect(turn.prompt).toContain(question);
        return reply.promise;
      };
      return async () => {
        reply.resolve(`**${advisor.lead}** ${advisor.evidence}`);
        const answer = pane(index).getByText(advisor.evidence, { exact: false });
        await answer.waitFor();
        await checkFit(answer);
      };
    });
    agent.script = async (turn) => {
      await Promise.all(
        advisors.map(({ role }) => useTool(turn, "ask_teammate", { teammate: role, message: question })),
      );
      return "Open with quality. Compare the base model’s training cost in the next sentence.";
    };
    const moderator = page.getByRole("textbox", { name: "Message Moderator", exact: true });
    await moderator.fill(question);
    await moderator.press("Enter");
    for (const [index, advisor] of advisors.entries()) {
      const panel = pane(index);
      await panel.getByText(question, { exact: true }).waitFor();
      await checkFit(panel.locator("header"));
      await checkFit(panel.locator(".composer"));
      await checkFit(panel.getByRole("button", { name: `${advisor.agent.name} · ${advisor.agent.model.name}` }));
    }
    const park = (index: number) => pane(index).locator("header b");
    await shot.frame(1.05, park(0), { focus });
    await releases[0]!();
    await shot.frame(1.6, park(0), { focus });
    await releases[1]!();
    await shot.frame(4.75, park(1), { focus, poster: true });
    shot.loop(0.6);
  },
});
