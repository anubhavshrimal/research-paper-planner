import { expect, type Locator } from "@playwright/test";
import { middle, runFeature } from "./feature.ts";

const crop = { width: 704, height: 427 };
await runFeature({
  id: "01-questions",
  title: "Translation results",
  camera: { viewport: { width: 704, height: 820 }, crop, output: { width: 1056, height: 640 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nOpen guidance for the question about your paper’s central problem.\n",
  async record({ page, shot }) {
    await page
      .locator(".side .pages")
      .getByRole("button", { name: /Questions/ })
      .click();
    const question = page.locator("#q1_1").locator("..");
    const label = question.locator("label");
    const answer = question.locator("textarea");
    const guidance = question.getByRole("button", { name: "Guidance for 1.1", exact: true });
    await expect(answer).toHaveValue(/Can a model translate a sentence without recurrent or convolutional layers/);
    // Make room for the answer and guidance in the same view.
    async function resizeAnswer(by: number) {
      const r = await answer.boundingBox();
      if (!r) throw Error("The answer field is missing.");
      await page.mouse.move(r.x + r.width - 3, r.y + r.height - 3);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width - 3, r.y + r.height - 3 + by, { steps: 6 });
      await page.mouse.up();
    }
    async function alignQuestion() {
      await question.evaluate((q) => {
        const column = q.closest(".column");
        if (!column) throw Error("Missing question column.");
        column.scrollTop += q.getBoundingClientRect().bottom - column.getBoundingClientRect().bottom + 1;
      });
    }
    await guidance.click();
    const panel = page.locator(".guidepanel");
    const heading = panel.getByRole("heading", { name: "Defining Your Central Problem" });
    const first = panel.getByText(/^A clear problem statement is the foundation/);
    await first.waitFor();
    await alignQuestion();
    const nextLine = panel.getByText("From the blog:", { exact: true });
    const initial = await label.boundingBox(),
      end = await first.boundingBox();
    if (!initial || !end) throw Error("Missing question or guidance.");
    const margin = 8;
    const increase = Math.round(crop.height - (end.y + end.height - initial.y) - margin - 4);
    await resizeAnswer(increase);
    await alignQuestion();
    const l = await label.boundingBox(),
      g = await first.boundingBox(),
      next = await nextLine.boundingBox();
    if (!l || !g || !next) throw Error("Missing guidance.");
    const top = Math.floor(l.y) - margin;
    const bottom = top + crop.height;
    if (bottom < g.y + g.height + 1 || bottom > next.y - 1)
      throw Error(
        `The bottom edge must be between the guidance paragraph and the next line. Crop ${top}–${bottom}, paragraph ends ${g.y + g.height}, next starts ${next.y}.`,
      );
    const focus = { x: crop.width / 2, y: top + crop.height / 2 };
    const quiet = { x: crop.width - 48, y: l.y + l.height + 145 };
    async function inside(locator: Locator) {
      const r = await locator.boundingBox();
      if (!r || r.x < 0 || r.x + r.width > crop.width || r.y < top || r.y + r.height > bottom)
        throw Error(`The camera cuts off ${locator}.`);
    }
    for (const subject of [label, answer, guidance, heading, first]) await inside(subject);
    expect(await answer.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    const scroll = await question.evaluate((q) => q.closest(".column")!.scrollTop);
    const guidedHeight = (await answer.boundingBox())!.height;
    await panel.getByRole("button", { name: "Close guidance", exact: true }).click();
    const discuss = question.getByRole("button", { name: "Discuss with the team", exact: true });
    const discussion = await discuss.boundingBox();
    if (!discussion) throw Error("Missing discussion button.");
    // Keep the next question below the opening frame.
    await resizeAnswer(bottom - 11 - discussion.y - discussion.height);
    await question.evaluate((q, scroll) => {
      q.closest(".column")!.scrollTop = scroll;
    }, scroll);
    for (const subject of [label, answer, guidance, discuss]) await inside(subject);
    const second = await page.locator('label[for="q1_2"]').boundingBox();
    if (!second || second.y < bottom) throw Error("A second question enters the shot.");
    await shot.frame(0.8, quiet, { focus });
    await shot.frame(0.7, guidance, { focus, click: true });
    await guidance.click();
    await alignQuestion();
    const openedHeight = (await answer.boundingBox())!.height;
    await resizeAnswer(guidedHeight - openedHeight);
    await alignQuestion();
    await expect(heading).toBeVisible();
    for (const subject of [label, answer, guidance, heading, first]) await inside(subject);
    const paragraph = await middle(first);
    await shot.frame(2.9, { x: crop.width - 24, y: paragraph.y }, { focus, poster: true });
    await shot.loop(0.6);
  },
});
