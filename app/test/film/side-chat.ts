import { expect } from "@playwright/test";
import { runFeature } from "./feature.ts";

const source = "Table 2 reports 28.4 BLEU for the big Transformer.";
const answer = "The base model scored 27.3 BLEU on the same test (Table 2).";
await runFeature({
  id: "11-side-chat",
  title: "Translation results",
  camera: { viewport: { width: 708, height: 728 }, crop: { width: 708, height: 525 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:03.300\nSelect a result and ask a follow-up in a side chat.\n\n00:00:03.300 --> 00:00:08.750\nAdd the side conversation to your next message in the main chat.\n",
  async record({ page, agent, shot }) {
    await page.locator(".room").waitFor();
    const close = page.getByRole("button", { name: "Close the side panel" });
    if (await close.isVisible()) await close.click();
    const room = page.locator(".talk"),
      panel = page.locator(".panel"),
      box = room.getByRole("textbox", { name: "Message Moderator" });
    agent.script = () => source;
    await box.fill("Which model scored 28.4 BLEU?");
    await box.press("Enter");
    const quote = room.getByText(source, { exact: true });
    await expect(quote).toBeVisible();
    await shot.frame(0.75, quote, { focus: { x: 354, y: 385 } });
    await quote.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const ask = page.getByRole("button", { name: "Ask in side chat", exact: true });
    await ask.waitFor();
    await shot.frame(1.2, ask, { focus: { x: 354, y: 385 }, click: true });
    await ask.click();
    const follow = panel.getByRole("textbox", { name: "Message Moderator" });
    await follow.fill("And the base model?");
    agent.script = () => answer;
    const send = panel.getByRole("button", { name: "Send", exact: true });
    await shot.frame(1.35, send, { focus: follow, click: true });
    await send.click();
    const reply = panel.getByText(answer, { exact: true });
    await expect(reply).toBeVisible();
    const add = panel.getByRole("button", { name: "Add to chat", exact: true });
    await expect(add).toBeEnabled();
    await shot.frame(1.85, reply, { focus: reply, poster: true });
    await shot.frame(0.95, add, { focus: add, click: true });
    await add.click();
    if (await close.isVisible()) await close.click();
    const chip = room.locator(".composer .chip").first();
    await expect(chip).toBeVisible();
    await box.fill("Keep both scores in the comparison.");
    await shot.frame(1.8, chip, { focus: box });
    agent.script = (turn) => {
      expect(turn.prompt).toContain(answer);
      return "I’ll use both Table 2 scores.";
    };
    await box.press("Enter");
    await expect(room.getByText("I’ll use both Table 2 scores.", { exact: true })).toBeVisible();
    shot.loop(0.85);
  },
});
