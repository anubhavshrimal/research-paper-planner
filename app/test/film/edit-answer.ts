import { expect, type Locator } from "@playwright/test";
import { useTool } from "../helpers.ts";
import { middle, runFeature } from "./feature.ts";

const oldText = "The big Transformer scored 28.4 BLEU (Table 2).";
const edited = "On English-to-German translation, the big Transformer scored 28.4 BLEU (Table 2).";
await runFeature({
  id: "03-answer",
  title: "Choose the opening",
  camera: { viewport: { width: 1230, height: 825 }, crop: { width: 850, height: 520 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:04.500\nEdit a suggested answer to name the translation task.\n\n00:00:04.500 --> 00:00:08.500\nUse the revised wording and verify it appears in the saved answer.\n",
  async record({ page, store, paperId, agent, shot }) {
    const room = page.locator(".talk");
    await page.locator(".room").waitFor();
    const close = page.getByRole("button", { name: "Close the side panel" });
    if (await close.isVisible()) await close.click();
    agent.script = async (turn) => {
      await useTool(turn, "propose_answer", {
        question_id: "q2_12",
        text: oldText,
        alternatives: [
          {
            from: "advisor-2",
            text: "The base Transformer scored 27.3 BLEU on English-to-German translation (Table 2).",
          },
        ],
        reason: "Vaswani et al., Table 2.",
      });
      return "Pick an opening sentence for the results.";
    };
    const box = room.getByRole("textbox", { name: "Message Moderator" });
    await box.fill("Suggest an opening sentence.");
    await box.press("Enter");
    const card = room.getByRole("region", { name: "Suggested answers" });
    await card.waitFor();
    const pane = await room.boundingBox();
    if (!pane) throw Error("The room must be visible in the answer clip.");
    const center = async (target: Locator) => ({ x: pane.x + pane.width / 2, y: (await middle(target)).y });
    const pick = card.getByRole("radio", { name: /28\.4/ });
    await pick.scrollIntoViewIfNeeded();
    await pick.click();
    const edit = card.getByRole("button", { name: "Edit this wording", exact: true }).first();
    await shot.frame(1, edit, { focus: await center(pick), click: true });
    await edit.click();
    const wording = card.getByRole("textbox", { name: "Your wording" });
    await expect(wording).toHaveValue(oldText);
    await shot.frame(0.8, wording, { focus: await center(wording) });
    await wording.fill("On English-to-German translation,");
    await shot.frame(0.55, wording, { focus: await center(wording) });
    await wording.fill(edited);
    const done = card.getByRole("button", { name: "Done", exact: true });
    await shot.frame(1.45, done, { focus: await center(wording), click: true, poster: true });
    await done.click();
    const updated = card.getByRole("radio", { name: /edited by you/ });
    await expect(updated).toContainText(edited);
    const use = room.getByRole("button", { name: "Use this answer", exact: true });
    await use.scrollIntoViewIfNeeded();
    await shot.frame(1.55, use, { focus: await center(card), click: true });
    await use.click();
    await expect.poll(() => store.get(paperId).answers.q2_12?.text).toBe(edited);
    const saved = room.locator(".line").filter({ hasText: "accepted" }).last();
    await saved.locator("summary").click();
    await expect(saved).toContainText(edited);
    await saved.scrollIntoViewIfNeeded();
    await shot.frame(2.3, saved, { focus: await center(saved) });
    shot.loop(0.85);
  },
});
