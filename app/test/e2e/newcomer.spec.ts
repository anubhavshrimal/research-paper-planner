import { useTool } from "../helpers.ts";
import type { Planner } from "./fixtures.ts";
import { expect, hold, test } from "./fixtures.ts";

const LONG = "Noise hides the birds that a survey is meant to count. ".repeat(12);

function suggesting(planner: Planner, ...questions: string[]) {
  planner.claude.script = async (turn) => {
    for (const question_id of questions)
      await useTool(turn, "propose_answer", { question_id, text: `For ${question_id}. ${LONG}` });
    return "Suggested.";
  };
}
const card = (planner: Planner) => planner.page.getByRole("region", { name: "Suggested answers" });
async function editFromHere(planner: Planner, message: number, button: string) {
  const { page } = planner;
  await page.locator(".bubble.mine").nth(message).hover();
  await page.getByRole("button", { name: "Edit from here" }).nth(message).click();
  await page.getByRole("dialog").getByRole("button", { name: button }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("a reload keeps the teammate whose permission request was open", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.pickTask("Read my material", /side chat/i);
  await planner.panel.getByRole("tab", { name: "Writer" }).click();
  planner.claude.script = async (turn) => String(await turn.approve({ title: "Write this file", detail: "a.tex" }));
  await planner.say("write", "Writer");
  await expect(page.getByRole("alertdialog")).toContainText("a.tex");
  await page.reload();
  await expect(page.getByRole("alertdialog")).toContainText("a.tex");
  await expect(planner.panel.getByRole("tab", { name: /^Writer/ })).toHaveAttribute("aria-selected", "true");
});

test("undo takes the message out of the box again, unless the author changed it", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("first");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await planner.box("Moderator").fill("typed before");
  await editFromHere(planner, 0, "Go back");
  await expect(planner.box("Moderator")).toHaveValue("first\n\ntyped before");
  await page.reload();
  await undo.click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(planner.box("Moderator")).toHaveValue("typed before");
  await editFromHere(planner, 0, "Go back");
  await planner.box("Moderator").fill("first, but shorter");
  await undo.click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(planner.box("Moderator")).toHaveValue("first, but shorter");
});

test("undo leaves the message of another teammate in its box", async ({ planner, page }) => {
  await planner.openPaper();
  const goBack = async (name: string) => {
    await page.getByRole("tab", { name }).click();
    await editFromHere(planner, 0, "Go back");
  };
  for (const name of ["Writer", "Moderator"]) {
    await page.getByRole("tab", { name }).click();
    await planner.say(`to the ${name}`, name);
    await expect(page.getByText("ok", { exact: true })).toBeVisible();
  }
  await goBack("Writer");
  await goBack("Moderator");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(planner.box("Moderator")).toHaveValue("");
  await page.getByRole("tab", { name: "Writer" }).click();
  await expect(planner.box("Writer")).toHaveValue("to the Writer");
});

test("a message that comes back does not become a reply to a suggestion that comes back", async ({ planner, page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await planner.openPaper();
  suggesting(planner, "q1_5");
  await planner.say("suggest");
  await page.getByRole("button", { name: "Answer the moderator" }).click();
  planner.claude.script = () => LONG.repeat(3);
  await planner.say("What about 1.6?");
  await expect(page.locator(".bubble.mine")).toHaveCount(2);
  await expect(page.locator(".thinking")).toHaveCount(0);
  await card(planner).getByRole("radio").click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect(card(planner)).toHaveCount(0);
  await editFromHere(planner, 1, "Restore files and answers too");
  await expect(card(planner)).toContainText("For q1_5");
  await expect(planner.box("Moderator")).toHaveValue("What about 1.6?");
  await expect(planner.chips).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeInViewport({ ratio: 1 });
  await planner.box("Moderator").press("Enter");
  await expect.poll(() => planner.claude.turns.length).toBe(3);
  expect(planner.claude.turns[2]?.prompt).toContain("What about 1.6?");
  expect(planner.claude.turns[2]?.prompt).not.toContain("my reply to your suggested answers");
});

test("the author can answer the moderator while a suggestion waits", async ({ planner, page }) => {
  await planner.openPaper();
  suggesting(planner, "q1_8");
  await planner.say("suggest");
  await expect(planner.chips).toHaveText(/About 1\.8/);
  await page.getByRole("button", { name: "Answer the moderator" }).click();
  await expect(planner.chips).toHaveCount(0);
  await expect(card(planner)).toContainText("For q1_8");
  planner.claude.script = () => "Good.";
  await planner.say("The numbers are real.");
  await expect(page.getByText("Good.")).toBeVisible();
  expect(planner.claude.turns[1]?.prompt).not.toContain("my reply to your suggested answers");
  await expect(planner.chips).toHaveText(/About 1\.8/);
  await page.getByRole("button", { name: "Answer the moderator" }).click();
  await page.getByRole("button", { name: "Reply about 1.8" }).click();
  await planner.say("Too long.");
  await expect.poll(() => planner.claude.turns[2]?.prompt).toContain("my reply to your suggested answers");
});

test("a message to the moderator stays one while others are on their way", async ({ planner, page }) => {
  await planner.openPaper();
  suggesting(planner, "q1_8");
  await planner.say("suggest");
  const answer = page.getByRole("button", { name: "Answer the moderator" });
  const { held, release } = await hold(page, "**/messages/**", "POST");
  planner.claude.script = () => new Promise(() => {});
  await answer.click();
  await planner.say("first answer");
  await expect.poll(() => held.length).toBe(1);
  await answer.click();
  await planner.box("Moderator").fill("second answer");
  await release();
  await expect(page.getByText("first answer")).toBeVisible();
  await expect(planner.chips).toHaveCount(0);
  await planner.box("Moderator").press("Enter");
  await expect(page.locator(".queued")).toContainText("second answer");
  await page.getByRole("button", { name: "Edit in the message box" }).click();
  await expect(planner.box("Moderator")).toHaveValue("second answer");
  await expect(planner.chips).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reply about 1.8" })).toBeVisible();
});

test("a rejected suggestion can be used again", async ({ planner, page }) => {
  await planner.openPaper();
  suggesting(planner, "q1_1");
  await planner.say("suggest");
  await card(planner).getByRole("button", { name: "Reject", exact: true }).click();
  await expect(card(planner)).toHaveCount(0);
  await page.locator(".line.rejected summary").click();
  await page.getByRole("button", { name: "Bring it back" }).click();
  await card(planner).getByRole("radio").click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toContain("For q1_1");
  expect(planner.project.proposals.map((p) => p.status)).toEqual(["accepted"]);
});

test("another view stays on the same suggestion", async ({ planner, page }) => {
  await planner.openPaper();
  suggesting(planner, "q1_1", "q1_2", "q1_3");
  await planner.say("suggest");
  await expect(card(planner)).toContainText("1/3");
  await card(planner).getByRole("button", { name: "Next question" }).click();
  await card(planner).getByRole("button", { name: "Next question" }).click();
  await page.getByRole("button", { name: "Side by side" }).click();
  await expect(page.locator(".pane")).toHaveCount(3);
  await expect(card(planner)).toContainText("3/3");
  suggesting(planner, "q1_4");
  await page.getByRole("button", { name: "Answer the moderator" }).click();
  await planner.say("one more");
  await expect(card(planner)).toContainText("For q1_4");
});

test("on a phone, a conversation opens instead of the side panel", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.pickTask("Read my material", /side chat/i);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(planner.panel).toBeVisible();
  await page.locator(".side").getByRole("button", { name: "Main thread" }).click();
  await expect(planner.panel).toHaveCount(0);
  await expect(page.locator(".talk").getByRole("textbox", { name: "Message Moderator" })).toBeInViewport();
  await page.locator(".side").getByRole("button", { name: "Read my material" }).click();
  await expect(planner.panel.getByRole("textbox", { name: "Message Moderator" })).toBeInViewport();
});

test("what a fresh reviewer gets stays on the page while the author types", async ({ planner, page }) => {
  await planner.openExample();
  await planner.pickTask("Fresh review", /^Main thread|main thread itself/);
  await page.locator(".talk .composer textarea").fill("Look at the table");
  await expect(page.getByText("Fresh reviewers get only the paper, no message.")).toBeVisible();
});

test("after an import, the page says what comes next", async ({ planner: _, page }) => {
  await page.locator("input[type=file]").setInputFiles({
    name: "paper.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ paperTitle: "Birds: (at night) \ud800", answers: {} })),
  });
  const next = page.getByText("Next: add your notes in Files, then ask the moderator to read them.");
  await expect(next).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export" }).click()]);
  expect(file.suggestedFilename()).toBe("Birds (at night) \ufffd.json");
  await next.getByRole("button", { name: "Files" }).click();
  await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
});
