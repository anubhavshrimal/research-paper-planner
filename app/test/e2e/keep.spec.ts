import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, hold, test } from "./fixtures.ts";

const answer = (page: Page) => page.getByRole("textbox", { name: /^1\.1\D/ });

test("editing a queued message keeps what is already in the message box", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.script = () => new Promise(() => {});
  await planner.say("one");
  await planner.say("two");
  await expect(page.locator(".queued")).toHaveText(/two/);
  await planner.box("Moderator").fill("three");
  await page.getByRole("button", { name: "Edit in the message box" }).click();
  await expect(planner.box("Moderator")).toHaveValue("two\n\nthree");
  await page.reload();
  await expect(planner.box("Moderator")).toHaveValue("two\n\nthree");
});

test("two tabs keep drafts for different chats, and share the draft of one chat", async ({
  planner,
  page,
  context,
}) => {
  await planner.openPaper();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole("tab", { name: "Writer" }).click();
  const writer = other.getByRole("textbox", { name: "Message Writer" });
  await planner.box("Moderator").fill("for the moderator");
  await writer.fill("for the writer");
  await page.reload();
  await expect(planner.box("Moderator")).toHaveValue("for the moderator");
  await other.getByRole("tab", { name: "Moderator" }).click();
  const shared = other.getByRole("textbox", { name: "Message Moderator" });
  await expect(shared).toHaveValue("for the moderator");
  await shared.fill("changed in the other tab");
  await expect(planner.box("Moderator")).toHaveValue("changed in the other tab");
  await planner.box("Moderator").press("Enter");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(shared).toHaveValue("");
  await page.getByRole("tab", { name: "Writer" }).click();
  await expect(planner.box("Writer")).toHaveValue("for the writer");
});

test("a message being sent comes back after a reload if the app never got it", async ({ planner, page }) => {
  await planner.openPaper();
  const { held } = await hold(page, "**/messages/**", "POST");
  await planner.say("precious");
  await expect.poll(() => held.length).toBe(1);
  await expect(planner.box("Moderator")).toHaveValue("");
  await page.reload();
  await expect(planner.box("Moderator")).toHaveValue("precious");
});

test("two messages being sent both come back after a reload if the app never got them", async ({ planner, page }) => {
  await planner.openPaper();
  const { held, release } = await hold(page, "**/messages/**", "POST");
  await planner.say("first");
  await expect.poll(() => held.length).toBe(1);
  await planner.say("second");
  await expect.poll(() => held.length).toBe(2);
  await expect(planner.box("Moderator")).toHaveValue("");
  await page.reload();
  // The reload can cancel them one by one, and then the last one comes first.
  await expect(planner.box("Moderator")).toHaveValue(/^(first\n\nsecond|second\n\nfirst)$/);
  await release();
});

test("opening a second tab does not cancel a message being sent", async ({ planner, page, context }) => {
  await planner.openPaper();
  const { held, release } = await hold(page, "**/messages/**", "POST");
  await planner.say("precious");
  await expect.poll(() => held.length).toBe(1);
  const other = await context.newPage();
  const asked: string[] = [];
  other.on("request", (request) => asked.push(request.url()));
  await other.goto(page.url());
  await expect(other.getByRole("textbox", { name: "Message Moderator" })).toHaveValue("");
  expect(asked.filter((url) => url.includes("submissions"))).toEqual([]);
  await release();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(other.locator(".bubble.mine")).toHaveText(/precious/);
  await expect(planner.box("Moderator")).toHaveValue("");
});

test("an open tab gets back the message that a closed tab was sending", async ({ planner, page, context }) => {
  await planner.openPaper();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.route("**/messages/**", (route) => route.abort());
  const { held } = await hold(other, "**/submissions", "POST");
  const box = other.getByRole("textbox", { name: "Message Moderator" });
  await box.fill("precious");
  await box.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await expect(planner.box("Moderator")).toHaveValue("");
  await other.close();
  await expect(planner.box("Moderator")).toHaveValue("precious");
});

test("a rule typed on the Guides page is kept until it is saved", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const rule = page.getByRole("textbox", { name: /^Your rules/ });
  await rule.fill("Use British spelling.");
  await page.reload();
  await expect(rule).toHaveValue("Use British spelling.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".levels .lv.every")).toBeVisible();
  await rule.fill("Never mind");
  await page.getByRole("button", { name: "Discard" }).click();
  await page.reload();
  await expect(rule).toHaveValue("Use British spelling.");
});

test("an answer typed just before a reload is saved", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("questions");
  await answer(page).fill("Birds are hard to hear");
  await page.reload();
  await expect(answer(page)).toHaveValue("Birds are hard to hear");
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Birds are hard to hear");
});

test("an answer that could not be saved is kept and saved later, from any page", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("questions");
  await page.route("**/answers/**", (route) => route.abort());
  await answer(page).fill("Written while the app was off");
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();
  await page.unroute("**/answers/**");
  await planner.goto("room");
  await page.reload();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Written while the app was off");
});

test("words typed while an answer is being saved are saved too", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("questions");
  const { held, release } = await hold(page, "**/answers/**", "PUT");
  await answer(page).fill("one");
  await expect.poll(() => held.length).toBe(1);
  await answer(page).fill("one two");
  await release();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("one two");
  await expect(answer(page)).toHaveValue("one two");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
});

for (const choice of ["Keep mine", "Use the other one"])
  test(`the same answer changed in two tabs: ${choice}`, async ({ planner, page, context }) => {
    await planner.openPaper();
    await planner.goto("questions");
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(answer(other)).toBeVisible();
    const { held, release } = await hold(page, "**/answers/**", "PUT");
    await answer(page).fill("mine");
    await expect.poll(() => held.length).toBe(1);
    await answer(other).fill("theirs");
    await expect.poll(() => planner.project.answers.q1_1?.text).toBe("theirs");
    await release();
    const notice = page.getByRole("group", { name: "This answer also changed somewhere else" });
    await expect(notice).toContainText("theirs");
    await expect(answer(page)).toHaveValue("mine");
    expect(planner.project.answers.q1_1?.text).toBe("theirs");
    await page.reload();
    await expect(answer(page)).toHaveValue("mine");
    await notice.getByRole("button", { name: choice }).click();
    const wanted = choice === "Keep mine" ? "mine" : "theirs";
    await expect(notice).toHaveCount(0);
    await expect(answer(page)).toHaveValue(wanted);
    await expect.poll(() => planner.project.answers.q1_1?.text).toBe(wanted);
    await page.reload();
    await expect(answer(page)).toHaveValue(wanted);
  });

test("a reloaded tab keeps its unsaved answer, also beside a tab that just opened", async ({
  planner,
  page,
  context,
}) => {
  await planner.openPaper();
  await planner.goto("questions");
  const other = await context.newPage();
  await other.goto(page.url());
  await context.route("**/answers/**", (route) => route.abort());
  await answer(page).fill("typed here");
  await other.reload();
  await expect(answer(other)).toBeVisible();
  await page.reload();
  await expect(answer(page)).toHaveValue("typed here");
  await expect(answer(other)).toHaveValue("");
});

test("two tabs that close with unsaved text for one answer both keep it", async ({ planner, page, context }) => {
  await planner.openPaper();
  await planner.goto("questions");
  const tabs = [await context.newPage(), await context.newPage()];
  await context.route("**/answers/**", (route) => route.abort());
  for (const [i, tab] of tabs.entries()) {
    await tab.goto(page.url());
    await answer(tab).fill(`from tab ${i + 1}`);
  }
  await page.goto("about:blank");
  for (const tab of tabs) await tab.close();
  await context.unroute("**/answers/**");
  await planner.goto("questions");
  const notice = page.getByRole("group", { name: "This answer also changed somewhere else" });
  await expect(notice).toBeVisible();
  const both = [await answer(page).inputValue(), await notice.locator(".pre").innerText()];
  expect(both.sort()).toEqual(["from tab 1", "from tab 2"]);
});

test("an open tab saves what a closing tab could not", async ({ planner, page, context }) => {
  await planner.openPaper();
  const other = await context.newPage();
  await other.goto(`${planner.url}/#/${planner.id}/questions`);
  await answer(other).fill("typed and closed");
  await other.close();
  await expect.poll(() => planner.project.answers.q1_1?.text, { timeout: 15_000 }).toBe("typed and closed");
  await planner.goto("questions");
  await expect(answer(page)).toHaveValue("typed and closed");
});

test("a suggested first message goes above what the author typed", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.box("Moderator").fill("my own words");
  await page.getByRole("button", { name: "Start with the first question" }).click();
  await expect(planner.box("Moderator")).toHaveValue(/first question\.\n\nmy own words$/);
});

test("edits to a suggested answer and its note survive a reload", async ({ planner, page }) => {
  await planner.openPaper();
  const { project } = planner;
  project.proposals.push({
    id: "p1",
    questionId: "q1_1",
    text: "Birds",
    reason: "",
    options: [{ from: "moderator", text: "Birds" }],
    many: false,
    by: "moderator",
    at: "2026-01-01",
    status: "open",
    threadId: planner.threads()[0]!.id,
    turn: "t",
  });
  planner.app.store.save(project);
  await planner.goto("questions");
  await page.reload();
  const card = page.locator(".suggestion");
  await card.getByRole("button", { name: "Edit this wording" }).click();
  await card.getByRole("textbox", { name: "Your wording" }).fill("Birds are loud");
  await card.getByRole("textbox", { name: "Note for the moderator" }).fill("shorter");
  await page.reload();
  await expect(card.getByText("Birds are loud")).toBeVisible();
  await expect(card.getByRole("textbox", { name: "Note for the moderator" })).toHaveValue("shorter");
});

test("undo shows what it would discard, and the author chooses", async ({ planner, page }) => {
  await planner.openPaper();
  const file = join(planner.app.store.dir(planner.id), "paper", "main.tex");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const goBack = async () => {
    await page.locator(".bubble.mine").first().hover();
    await page.getByRole("button", { name: "Edit from here" }).first().click();
    await page.getByRole("button", { name: "Restore files and answers too" }).click();
  };
  writeFileSync(file, "A");
  await planner.say("first");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  writeFileSync(file, "B");
  await goBack();
  writeFileSync(file, "C");
  planner.app.store.setAnswer(planner.id, "q1_1", "written later", "you");
  await undo.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("paper/main.tex");
  await expect(dialog).toContainText("Answer 1.1");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("ok", { exact: true })).toHaveCount(0);
  await undo.click();
  await dialog.getByRole("button", { name: "Bring back the chat only" }).click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  expect(planner.project.answers.q1_1?.text).toBe("written later");
  await expect(page.getByRole("button", { name: "Undo the files too" })).toBeVisible();
  await goBack();
  writeFileSync(file, "D");
  await undo.click();
  await dialog.getByRole("button", { name: "Discard these and undo" }).click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  expect(planner.project.answers.q1_1?.text).toBe("written later");
});

test("going back to a task brings back the task and the note", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.pickTask("Continue the questionnaire", /^Main thread/);
  await expect(planner.chips).toHaveText(/Continue the questionnaire/);
  await planner.say("Start with the title");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).first().click();
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(planner.chips).toHaveText(/Continue the questionnaire/);
  await expect(planner.box("Moderator")).toHaveValue("Start with the title");
});

test("an interrupted comparison offers to run the reviews again", async ({ planner, page }) => {
  await planner.openPaper();
  writeFileSync(join(planner.app.store.dir(planner.id), "paper", "main.tex"), "x");
  planner.claude.script = planner.codex.script = (t) => {
    if (t.context.role.kind === "reviewer") throw new Error("Not signed in.");
    return "compared";
  };
  planner.app.room.runTask(planner.id, planner.threads()[0]!.id, "judge");
  await expect(page.locator(".queued")).toContainText("The reviews did not finish");
  planner.claude.script = planner.codex.script = () => "compared";
  await page.getByRole("button", { name: "Run the reviews again" }).click();
  await expect(page.getByText("compared", { exact: true })).toBeVisible();
  await expect(page.locator(".queued")).toHaveCount(0);
});

test("an open conversation menu follows the conversation", async ({ planner, page }) => {
  await planner.openPaper();
  const { release } = await hold(page, `**/api/projects/${planner.id}`, "GET");
  await planner.say("hello");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await planner.row("Main thread").click({ button: "right" });
  const fork = page.getByRole("menuitem", { name: "Fork" });
  await expect(fork).toBeDisabled();
  await release();
  await expect(fork).toBeEnabled();
  await fork.click();
  await expect(planner.row("Main thread (fork)")).toBeVisible();
});
