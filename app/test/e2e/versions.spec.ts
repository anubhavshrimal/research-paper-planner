import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Planner } from "./fixtures.ts";
import { expect, hold, test } from "./fixtures.ts";

const box = (page: Page, name: RegExp | string) => page.getByRole("textbox", { name });
const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true });

const unsure = (page: Page) => page.getByRole("status").filter({ hasText: "not clear whether" });

/** Messages arrive, except the one with the text `lost`, but the page hears nothing about any of them. */
async function cutOff(page: Page, lost?: string) {
  let isDown = true;
  await page.route("**/messages/**", async (route) => {
    if (!isDown) return route.continue();
    if (route.request().postDataJSON().text !== lost) await route.fetch();
    await route.abort();
  });
  await page.route("**/submissions", (route) => (isDown ? route.abort() : route.continue()));
  return {
    restore() {
      isDown = false;
    },
  };
}

function suggest(planner: Planner, ...others: string[]) {
  const text = "Birds";
  const { project } = planner;
  project.proposals.push({
    id: "p1",
    questionId: "q1_1",
    text,
    reason: "",
    options: [text, ...others].map((option) => ({ from: "moderator", text: option })),
    many: false,
    by: "moderator",
    at: "2026-01-01",
    status: "open",
    threadId: planner.threads()[0]!.id,
    turn: "t",
  });
  planner.app.store.save(project);
}

test("going back asks again when an answer changed after the author looked", async ({ planner, page }) => {
  await planner.openPaper();
  const file = join(planner.app.store.dir(planner.id), "paper", "main.tex");
  writeFileSync(file, "A");
  await planner.say("first");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  writeFileSync(file, "B");
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("paper/main.tex");
  planner.app.store.setAnswer(planner.id, "q1_1", "typed in another tab", "you");
  await dialog.getByRole("button", { name: "Restore files and answers too" }).click();
  await expect(dialog).toContainText("Something changed while this was open");
  await expect(dialog).toContainText("Answer 1.1");
  expect(planner.project.answers.q1_1?.text).toBe("typed in another tab");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Restore files and answers too" }).click();
  await expect(dialog).toHaveCount(0);
  expect(planner.project.answers.q1_1).toBeUndefined();
});

test("going back asks again when newer messages would go too", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("first");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).first().click();
  const dialog = page.getByRole("dialog");
  const goBack = dialog.getByRole("button", { name: "Go back", exact: true });
  await expect(goBack).toBeEnabled();
  await planner.app.room.send(planner.id, planner.threads()[0]!.id, "moderator", "from another tab");
  await expect(page.getByText("ok", { exact: true })).toHaveCount(2);
  await goBack.click();
  await expect(dialog).toContainText("The later message in this chat goes too");
  await expect(page.getByText("from another tab")).toBeVisible();
  await goBack.click();
  await expect(page.getByText("ok", { exact: true })).toHaveCount(0);
});

for (const [level, url] of [
  ["Every paper", "**/api/settings"],
  ["This paper", "**/api/projects/*"],
] as const)
  test(`a rule typed while another is being saved is kept: ${level}`, async ({ planner, page }) => {
    await planner.openPaper();
    await planner.goto("guides");
    await page.getByRole("button", { name: level }).click();
    const rule = box(page, /^Your rules/);
    const { held, release } = await hold(page, url, "PUT", "PATCH");
    await rule.fill("First rule.");
    await saveButton(page).click();
    await expect.poll(() => held.length).toBe(1);
    await rule.fill("Second rule.");
    await release();
    await expect(page.locator(".levels").getByText("First rule.")).toBeVisible();
    await expect(rule).toHaveValue("Second rule.");
    await page.reload();
    await page.getByRole("button", { name: level }).click();
    await expect(rule).toHaveValue("Second rule.");
    await saveButton(page).click();
    await expect(page.locator(".levels").getByText("Second rule.")).toBeVisible();
  });

test("going back to the old rule while a new one is being saved counts as an edit", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const rule = box(page, /^Your rules/);
  await rule.fill("Old.");
  await saveButton(page).click();
  await expect(page.locator(".levels").getByText("Old.")).toBeVisible();
  const { held, release } = await hold(page, "**/api/settings", "PUT", "PATCH");
  await rule.fill("New.");
  await saveButton(page).click();
  await expect.poll(() => held.length).toBe(1);
  await rule.fill("Old.");
  await release();
  await expect(page.locator(".levels").getByText("New.")).toBeVisible();
  await expect(rule).toHaveValue("Old.");
  await expect(saveButton(page)).toBeEnabled();
});

test("two tabs save different rules, and choose when they change the same one", async ({ planner, page, context }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(box(other, /^Your rules/)).toBeVisible();
  await box(page, /^Your rules/).fill("General rule.");
  await saveButton(page).click();
  await expect(page.locator(".levels").getByText("General rule.")).toBeVisible();

  await other.getByRole("navigation").getByRole("button", { name: "Abstract", exact: true }).click();
  await box(other, /^Your rules/).fill("Abstract rule.");
  await saveButton(other).click();
  await expect(other.locator(".levels").getByText("Abstract rule.")).toBeVisible();
  expect(planner.app.store.readSettings()?.rules.every).toEqual({
    general: "General rule.",
    abstract: "Abstract rule.",
  });

  await page.getByRole("navigation").getByRole("button", { name: "Abstract", exact: true }).click();
  await box(page, /^Your rules/).fill("My abstract rule.");
  await saveButton(page).click();
  const notice = page.getByRole("group", { name: "This rule also changed somewhere else" });
  await expect(notice).toContainText("Abstract rule.");
  expect(planner.app.store.readSettings()?.rules.every.abstract).toBe("Abstract rule.");
  await notice.getByRole("button", { name: "Keep mine" }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => planner.app.store.readSettings()?.rules.every.abstract).toBe("My abstract rule.");
});

test("a team edit made during a save is not called saved, and rules from another tab stay", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  await planner.goto("team");
  const instructions = box(page, "Instructions for Writer");
  await page.getByText("Your instructions for Writer").click();
  const rule = { guide: "general", text: "Be brief.", base: "" };
  const { held, release } = await hold(page, "**/api/settings", "PUT", "PATCH");
  await instructions.fill("one");
  await saveButton(page).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.request("PATCH", "settings", { rule });
  await instructions.fill("one two");
  const answered = page.waitForResponse("**/api/start");
  await release();
  await answered;
  await expect(instructions).toHaveValue("one two");
  await expect(saveButton(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveCount(0);
  expect(planner.app.store.readSettings()?.rules.every.general).toBe("Be brief.");
  await saveButton(page).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  expect(planner.app.store.readSettings()?.team.find((r) => r.id === "writer")?.instructions).toBe("one two");
});

test("two tabs that change the team are asked which one to keep", async ({ planner, page, context }) => {
  await planner.openPaper();
  await planner.goto("team");
  await saveButton(page).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  const other = await context.newPage();
  await other.goto(page.url());
  await box(other, "Name").first().fill("Boss");
  await box(page, "Name").first().fill("Chair");
  await saveButton(page).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  await saveButton(other).click();
  const notice = other.getByRole("group", { name: "This team also changed somewhere else" });
  await expect(notice).toContainText("Chair");
  await notice.getByRole("button", { name: "Use the other one" }).click();
  await expect(box(other, "Name").first()).toHaveValue("Chair");
  expect(planner.app.store.readSettings()?.team[0]?.name).toBe("Chair");
});

test("a title typed while another is being saved is kept", async ({ planner, page }) => {
  await planner.openPaper();
  const title = box(page, "Paper title");
  const { held, release } = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Night birds");
  await title.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await title.fill("Night birds in cities");
  await release();
  await expect.poll(() => planner.project.title).toBe("Night birds");
  await planner.say("hello");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(title).toHaveValue("Night birds in cities");
  await expect.poll(() => planner.project.title).toBe("Night birds in cities");
});

test("a message the agent already handled does not come back after a reload", async ({ planner, page }) => {
  await planner.openPaper();
  await page.route("**/messages/**", async (route) => {
    await route.fetch();
    // The page never hears that the app has it.
  });
  await planner.say("only once");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(planner.box("Moderator")).toHaveValue("");
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).join())).not.toContain("rpp-draft-");
  await expect(planner.box("Moderator")).toHaveValue("");
  expect(planner.claude.turns.length).toBe(1);
});

test("a message with a lost answer runs once, and the page says what it does not know", async ({ planner, page }) => {
  await planner.openPaper();
  const network = await cutOff(page);
  await planner.say("only once");
  await expect(unsure(page)).toContainText("only once");
  await expect(planner.box("Moderator")).toHaveValue("");
  network.restore();
  await expect(unsure(page)).toHaveCount(0);
  await expect(planner.box("Moderator")).toHaveValue("");
  await expect(page.getByText("ok", { exact: true })).toHaveCount(1);
  expect(planner.claude.turns.length).toBe(1);
});

test("Send stays on a phone below a long message with a lost answer", async ({ planner, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await planner.openPaper();
  const network = await cutOff(page);
  await planner.box("Moderator").fill("A long line about birds.\n".repeat(30));
  await planner.box("Moderator").press("Enter");
  await expect(unsure(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Send|Queue message)$/ })).toBeInViewport({ ratio: 1 });
  await expect(planner.box("Moderator")).toBeInViewport({ ratio: 1 });
  network.restore();
  await expect(unsure(page)).toHaveCount(0);
});

test("a blank wording cannot be used as the answer", async ({ planner, page }) => {
  await planner.openPaper();
  suggest(planner);
  await planner.goto("questions");
  await page.reload();
  const card = page.locator(".suggestion");
  await card.getByRole("button", { name: "Edit this wording" }).click();
  await box(page, "Your wording").fill("  ");
  await card.getByRole("button", { name: "Done" }).click();
  await expect(card.getByRole("button", { name: "Use this answer" })).toBeDisabled();
  await planner.goto("room");
  await page.getByRole("button", { name: "Edit this wording" }).click();
  await box(page, "Your wording").fill("");
  await expect(page.getByRole("button", { name: "Use this answer" })).toBeDisabled();
  expect(planner.project.answers.q1_1).toBeUndefined();
});

for (const place of ["questions", "room"])
  test(`a suggestion does not replace an answer that changed since: ${place}`, async ({ planner, page }) => {
    await planner.openPaper();
    suggest(planner);
    await planner.goto(place);
    await page.reload();
    if (place === "room") await page.locator(".ask-card .pick").click();
    const use = page.getByRole("button", { name: "Use this answer" });
    await expect(use).toBeEnabled();
    planner.app.store.setAnswer(planner.id, "q1_1", "typed in another tab", "you");
    const asked: string[] = [];
    let isYes = false;
    page.on("dialog", (d) => {
      asked.push(d.message());
      return isYes ? d.accept() : d.dismiss();
    });
    await use.click();
    await expect.poll(() => asked.join()).toContain("typed in another tab");
    expect(planner.project.answers.q1_1?.text).toBe("typed in another tab");
    isYes = true;
    await use.click();
    await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Birds");
  });

test("a suggestion picked before the answer changed asks, also when the page knows of the change", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  suggest(planner);
  await page.reload();
  await page.locator(".ask-card .pick").click();
  planner.app.store.setAnswer(planner.id, "q1_1", "typed in another tab", "you");
  planner.app.room.chats.projectChanged(planner.id);
  await expect(page.getByText("Your current answer")).toBeVisible();
  let asked = "";
  page.on("dialog", (d) => {
    asked = d.message();
    return d.dismiss();
  });
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => asked).toContain("typed in another tab");
  expect(planner.project.answers.q1_1?.text).toBe("typed in another tab");
});

test("a suggestion cannot be edited while it is being saved", async ({ planner, page }) => {
  await planner.openPaper();
  suggest(planner);
  await page.reload();
  await page.getByRole("button", { name: "Edit this wording" }).click();
  await box(page, "Your wording").fill("Owls");
  const { held, release } = await hold(page, "**/proposals/**", "POST");
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => held.length).toBe(1);
  await expect(page.locator(".ask-card")).toHaveAttribute("inert");
  await planner.goto("files");
  await expect(page.locator(".ask-card")).toHaveCount(0);
  await planner.goto("room");
  await expect(page.locator(".ask-card")).toHaveAttribute("inert");
  await release();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Owls");
});

test("a rule or a team edit typed right after taking the other version is kept", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const rule = box(page, /^Your rules/);
  await rule.fill("Mine.");
  await planner.request("PATCH", "settings", { rule: { guide: "general", text: "Theirs.", base: "" } });
  await saveButton(page).click();
  const takeOther = page.getByRole("button", { name: "Use the other one" });
  await expect(takeOther).toBeVisible();
  const rules = await hold(page, "**/api/start", "GET");
  await takeOther.click();
  await expect.poll(() => rules.held.length).toBe(1);
  await rule.fill("A newer rule.");
  const loaded = page.waitForResponse("**/api/start");
  await rules.release();
  await loaded;
  await expect(page.locator(".levels").getByText("Theirs.")).toBeVisible();
  await expect(rule).toHaveValue("A newer rule.");

  await planner.goto("team");
  const name = box(page, "Name").first();
  await saveButton(page).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  const { team } = planner.app.store.readSettings()!;
  await name.fill("Chair");
  const roles = team.map((r, i) => (i ? r : { ...r, name: "Boss" }));
  await planner.request("PATCH", "settings", { team: { roles, base: team } });
  await saveButton(page).click();
  await expect(takeOther).toBeVisible();
  const teams = await hold(page, "**/api/start", "GET");
  await takeOther.click();
  await expect.poll(() => teams.held.length).toBe(1);
  await name.fill("Captain");
  const reloaded = page.waitForResponse("**/api/start");
  await teams.release();
  await reloaded;
  await expect(name).toHaveValue("Captain");
});

test("a name does not replace one that changed while it was on its way", async ({ planner, page }) => {
  await planner.openPaper();
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    return d.dismiss();
  });
  const paper = await hold(page, "**/api/projects/*", "PATCH");
  await box(page, "Paper title").fill("Mine");
  await box(page, "Paper title").press("Enter");
  await expect.poll(() => paper.held.length).toBe(1);
  await planner.request("PATCH", `projects/${planner.id}`, { title: "Theirs" });
  await paper.release();
  await expect.poll(() => asked.join()).toContain("Theirs");
  await expect(box(page, "Paper title")).toHaveValue("Theirs");
  expect(planner.project.title).toBe("Theirs");

  const { id, title } = planner.threads()[0]!;
  const chat = await hold(page, "**/threads/*", "PATCH");
  await planner.row(title).getByRole("button", { name: title, exact: true }).dblclick();
  await box(page, "Conversation name").fill("My chat");
  await box(page, "Conversation name").press("Enter");
  await expect.poll(() => chat.held.length).toBe(1);
  await planner.request("PATCH", `projects/${planner.id}/threads/${id}`, { title: "Their chat" });
  await chat.release();
  await expect.poll(() => asked.at(-1)).toContain("Their chat");
  expect(planner.threads()[0]!.title).toBe("Their chat");
});

test("closing a side chat that just got a message does not delete it", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.panel.getByRole("button", { name: "Add a tab" }).click();
  await page.getByRole("menuitem", { name: /^New side chat/ }).click();
  await expect(planner.panel.getByRole("tab", { name: "Side chat" })).toBeVisible();
  const { id } = planner.threads().find((t) => t.parentId)!;
  const { held, release } = await hold(page, "**/threads/**", "DELETE");
  await page.getByRole("button", { name: "Close Side chat", exact: true }).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.app.room.send(planner.id, id, "moderator", "from another tab");
  const answered = page.waitForResponse((r) => r.request().method() === "DELETE");
  await release();
  await answered;
  expect(planner.threads().map((t) => t.id)).toContain(id);
});

test("the message comes back when the page never heard that the chat went back", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.say("a long message");
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await page.route("**/rewind/**", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
  });
  await page.locator(".bubble.mine").hover();
  await page.getByRole("button", { name: "Edit from here" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Go back", exact: true }).click();
  await expect(page.getByText("ok", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(planner.box("Moderator")).toHaveValue("a long message");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("ok", { exact: true })).toBeVisible();
  await expect(planner.box("Moderator")).toHaveValue("");
});

test("what the author typed after a message with a lost answer is not sent with it again", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  const network = await cutOff(page);
  await planner.say("first");
  await expect(unsure(page)).toContainText("first");
  await planner.box("Moderator").fill("second");
  network.restore();
  await planner.box("Moderator").press("Enter");
  await expect(page.getByText("ok", { exact: true })).toHaveCount(2);
  await expect(unsure(page)).toHaveCount(0);
  await expect(planner.box("Moderator")).toHaveValue("");
  const sent = planner.claude.turns.map((turn) => turn.prompt);
  expect(sent.length).toBe(2);
  expect(sent[1]).not.toContain("first");
});

test("of several messages with lost answers, only the one that never arrived comes back", async ({ planner, page }) => {
  await planner.openPaper();
  const network = await cutOff(page, "never arrived");
  for (const [i, text] of ["Review the introduction.", "never arrived", "Check the citations."].entries()) {
    await planner.say(text);
    await expect(unsure(page).locator(".pre")).toHaveCount(i + 1);
  }
  await expect(page.getByText("ok", { exact: true })).toHaveCount(2);
  await page.reload();
  await expect(unsure(page).locator(".pre")).toHaveCount(3);
  network.restore();
  await expect(planner.box("Moderator")).toHaveValue("never arrived");
  await expect(unsure(page)).toHaveCount(0);
  await planner.box("Moderator").press("Enter");
  await expect(page.getByText("ok", { exact: true })).toHaveCount(3);
  const { messages } = planner.app.store.readChat(planner.id, planner.threads()[0]!.id, "moderator");
  expect(messages.filter((m) => m.from === "you").map((m) => m.text)).toEqual([
    "Review the introduction.",
    "Check the citations.",
    "never arrived",
  ]);
});

test("words typed while the page asks about an earlier message are kept, and nothing goes twice", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  const network = await cutOff(page, "first");
  const input = planner.box("Moderator");
  await planner.say("first");
  await expect(unsure(page)).toContainText("first");
  await input.fill("typed since");
  network.restore();
  await expect(input).toHaveValue("first\n\ntyped since");
  await input.press("Enter");
  await expect(page.getByText("ok", { exact: true })).toHaveCount(1);
  await expect(input).toHaveValue("");
  expect(planner.claude.turns.length).toBe(1);
});

test("a title set back while a new one is being saved is saved too", async ({ planner, page }) => {
  await planner.openPaper("Bird calls");
  const title = box(page, "Paper title");
  const { held, release } = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Bats");
  await title.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  const titles: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH") titles.push(`${planner.project.title}, then ${r.postDataJSON().title}`);
  });
  await title.fill("Bird calls");
  await title.press("Enter");
  await release();
  // The second save waits for the first, so they cannot arrive in the other order.
  await expect.poll(() => titles.at(0)).toBe("Bats, then Bird calls");
  await expect.poll(() => planner.project.title).toBe("Bird calls");
  await expect(title).toHaveValue("Bird calls");
});

test("Questions compares with the answer that the author saw when they edited the wording", async ({
  planner,
  page,
  context,
}) => {
  await planner.openPaper();
  suggest(planner);
  await planner.goto("questions");
  await page.reload();
  const card = page.locator(".suggestion").first();
  await card.getByRole("button", { name: "Edit this wording" }).click();
  await box(page, "Your wording").fill("Urban birds");
  await card.getByRole("button", { name: "Done" }).click();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator("#q1_1").fill("Final answer from my other tab");
  await other.locator("#q1_1").blur();
  await expect(page.locator("#q1_1")).toHaveValue("Final answer from my other tab");
  let asked = "";
  page.on("dialog", (d) => {
    asked = d.message();
    return d.dismiss();
  });
  await card.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => asked).toContain("Final answer from my other tab");
  expect(planner.project.answers.q1_1?.text).toBe("Final answer from my other tab");
});

test("Questions asks for the preselected option too, but not about what the author typed here", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  suggest(planner);
  await planner.goto("questions");
  await page.reload();
  const use = page.getByRole("button", { name: "Use this answer" });
  await expect(use).toBeEnabled();
  planner.app.store.setAnswer(planner.id, "q1_1", "theirs", "you");
  planner.app.room.chats.projectChanged(planner.id);
  await expect(page.locator("#q1_1")).toHaveValue("theirs");
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    return d.dismiss();
  });
  await use.click();
  await expect.poll(() => asked.join()).toContain("theirs");
  await page.locator("#q1_1").fill("my own words");
  await page.locator("#q1_1").blur();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("my own words");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await use.click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Birds");
  expect(asked.length).toBe(1);
});

test("a note on the Questions page stays with its suggestion until the app has it", async ({ planner, page }) => {
  await planner.openPaper();
  suggest(planner);
  await planner.goto("questions");
  await page.reload();
  const note = box(page, "Note for the moderator");
  const { held, release } = await hold(page, "**/proposals/**", "POST");
  await note.fill("First note");
  await page.getByRole("button", { name: "Send choice and note" }).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.goto("files");
  await expect(note).toHaveCount(0);
  await planner.goto("questions");
  await expect(page.locator(".suggestion").first()).toHaveAttribute("inert");
  await page.reload();
  // The reload cancelled it, so the note comes back.
  await expect(note).toHaveValue("First note");
  await expect(page.locator(".suggestion").first()).not.toHaveAttribute("inert");
  await release().catch(() => {});
  await page.getByRole("button", { name: "Send choice and note" }).click();
  await expect.poll(() => planner.claude.turns.length).toBe(1);
  expect(planner.claude.turns[0]!.prompt).toContain("First note");
});

for (const [level, url] of [
  ["Every paper", "**/api/settings"],
  ["This paper", "**/api/projects/*"],
] as const)
  test(`a rule cleared while it is being saved stays cleared after a reload: ${level}`, async ({ planner, page }) => {
    await planner.openPaper();
    await planner.goto("guides");
    await page.getByRole("button", { name: level }).click();
    const rule = box(page, /^Your rules/);
    let isSaved = false;
    let isSilent = true;
    await page.route(url, async (route) => {
      if (route.request().method() !== "PATCH" || !isSilent) return route.fallback();
      await route.fetch();
      isSaved = true;
    });
    await rule.fill("Cite the seed paper.");
    await saveButton(page).click();
    await expect.poll(() => isSaved).toBe(true);
    await rule.fill("");
    isSilent = false;
    await page.reload();
    await page.getByRole("button", { name: level }).click();
    await expect(page.locator(".levels").getByText("Cite the seed paper.")).toBeVisible();
    await expect(rule).toHaveValue("");
    await saveButton(page).click();
    await expect(page.locator(".levels").getByText("Cite the seed paper.")).toHaveCount(0);
    await expect(page.getByRole("group", { name: "This rule also changed" })).toHaveCount(0);
  });

test("a rule edited again after the page never heard of its save does not conflict with itself", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  await planner.goto("guides");
  const rule = box(page, /^Your rules/);
  let isDown = true;
  await page.route("**/api/settings", async (route) => {
    if (!isDown) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await rule.fill("One.");
  await saveButton(page).click();
  await expect.poll(() => planner.app.store.readSettings()?.rules.every.general).toBe("One.");
  isDown = false;
  await rule.fill("One. Two.");
  await saveButton(page).click();
  await expect.poll(() => planner.app.store.readSettings()?.rules.every.general).toBe("One. Two.");
  await expect(page.getByRole("group", { name: "This rule also changed" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard" })).toHaveCount(0);
});

test("a team edit made after leaving during a save is kept, also after a reload", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("team");
  const name = box(page, "Name").first();
  const { held, release } = await hold(page, "**/api/settings", "PATCH");
  await name.fill("Chair ");
  await saveButton(page).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.goto("files");
  await expect(name).toHaveCount(0);
  await planner.goto("team");
  await expect(name).toHaveValue("Chair");
  await name.fill("Captain");
  await release();
  await expect.poll(() => planner.app.store.readSettings()?.team[0]?.name).toBe("Chair");
  await page.reload();
  await expect(name).toHaveValue("Captain");
  await saveButton(page).click();
  await expect.poll(() => planner.app.store.readSettings()?.team[0]?.name).toBe("Captain");
  await name.fill("Never mind");
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(name).toHaveValue("Captain");
});

test("a title typed just before a reload is saved", async ({ planner, page }) => {
  await planner.openPaper("Bird calls");
  const title = box(page, "Paper title");
  const { held } = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Bats");
  await title.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await title.fill("Bats at night");
  await page.unrouteAll();
  await page.reload();
  await expect.poll(() => planner.project.title).toBe("Bats at night");
  await expect(title).toHaveValue("Bats at night");
});

test("only the newest title asks about a change from somewhere else", async ({ planner, page }) => {
  await planner.openPaper("Bird calls");
  const title = box(page, "Paper title");
  const asked: string[] = [];
  let isYes = true;
  page.on("dialog", (d) => {
    asked.push(d.message());
    return isYes ? d.accept() : d.dismiss();
  });
  const first = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Older");
  await title.press("Enter");
  await expect.poll(() => first.held.length).toBe(1);
  await title.fill("Latest");
  await title.press("Enter");
  await planner.request("PATCH", `projects/${planner.id}`, { title: "External" });
  await first.release();
  await expect.poll(() => planner.project.title).toBe("Latest");
  await expect(title).toHaveValue("Latest");
  expect(asked.length).toBe(1);

  isYes = false;
  const second = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Older again");
  await title.press("Enter");
  await expect.poll(() => second.held.length).toBe(1);
  await title.fill("Not sent yet");
  await planner.request("PATCH", `projects/${planner.id}`, { title: "External again" });
  const answered = page.waitForResponse((r) => r.request().method() === "PATCH");
  await second.release();
  await answered;
  await expect(title).toHaveValue("Not sent yet");
  expect(asked.length).toBe(1);
  isYes = true;
  await title.press("Enter");
  await expect.poll(() => planner.project.title).toBe("Not sent yet");
  expect(asked[1]).toContain("External again");
});

test("the same title saved again after another one survives a reload", async ({ planner, page }) => {
  await planner.openPaper("Bird calls");
  const title = box(page, "Paper title");
  let isHolding = true;
  let isInterim = false;
  const { held, release } = await hold(page, "**/api/projects/*", "PATCH");
  await title.fill("Final");
  await title.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  for (const text of ["Interim", "Final"]) {
    await title.fill(text);
    await title.press("Enter");
  }
  await page.route("**/api/projects/*", async (route) => {
    if (route.request().method() !== "PATCH" || !isHolding) return route.fallback();
    if (route.request().postDataJSON().title !== "Interim") return route.fallback();
    await route.fetch();
    isInterim = true;
  });
  await release();
  await expect.poll(() => isInterim).toBe(true);
  expect(planner.project.title).toBe("Interim");
  isHolding = false;
  await page.reload();
  await expect.poll(() => planner.project.title).toBe("Final");
  await expect(title).toHaveValue("Final");
});

test("Questions compares with the text in the field, not with an answer it does not show", async ({
  planner,
  page,
}) => {
  await planner.openPaper();
  suggest(planner, "Bats");
  await planner.goto("questions");
  await page.reload();
  const field = page.locator("#q1_1");
  const { held, release } = await hold(page, "**/answers/**", "PUT");
  await field.fill("Local draft");
  await field.blur();
  await expect.poll(() => held.length).toBe(1);
  planner.app.store.setAnswer(planner.id, "q1_1", "Remote version", "you");
  const heard = page.waitForResponse(`**/api/projects/${planner.id}`);
  planner.app.room.chats.projectChanged(planner.id);
  await heard;
  await expect(field).toHaveValue("Local draft");
  let asked = "";
  page.on("dialog", (d) => {
    asked = d.message();
    return d.dismiss();
  });
  await page.locator(".suggestion .pick").nth(1).click();
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => asked).toContain("Remote version");
  expect(planner.project.answers.q1_1?.text).toBe("Remote version");
  await release();
});

test("a rule that was discarded while it waited is not saved", async ({ planner, page }) => {
  await planner.openPaper();
  await planner.goto("guides");
  const rule = box(page, /^Your rules/);
  const { held, release } = await hold(page, "**/api/settings", "PATCH");
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH") sent.push(r.postDataJSON().rule.text);
  });
  await rule.fill("Cite the seed paper.");
  await saveButton(page).click();
  await expect.poll(() => held.length).toBe(1);
  await rule.fill("Discarded.");
  await saveButton(page).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(rule).toHaveValue("");
  await held.splice(0)[0]!.abort();
  await release();
  await rule.fill("Last.");
  await saveButton(page).click();
  await expect.poll(() => planner.app.store.readSettings()?.rules.every.general).toBe("Last.");
  expect(sent).toEqual(["Cite the seed paper.", "Last."]);
});

test("a suggestion that is being answered on the Questions page waits in the Room too", async ({ planner, page }) => {
  await planner.openPaper();
  suggest(planner);
  await planner.goto("questions");
  await page.reload();
  const { held, release } = await hold(page, "**/proposals/**", "POST");
  await box(page, "Note for the moderator").fill("Name the species");
  await page.getByRole("button", { name: "Send choice and note" }).click();
  await expect.poll(() => held.length).toBe(1);
  await planner.goto("room");
  await expect(page.locator(".ask-card")).toHaveAttribute("inert");
  await release();
  await expect.poll(() => planner.claude.turns.length).toBe(1);
  expect(planner.claude.turns[0]!.prompt).toContain("Name the species");
});

test("a picked option, and the answer it was compared with, survive a reload", async ({ planner, page }) => {
  await planner.openPaper();
  suggest(planner, "Bats");
  await planner.goto("questions");
  await page.reload();
  await page.locator(".suggestion .pick").nth(1).click();
  planner.app.store.setAnswer(planner.id, "q1_1", "typed in another tab", "you");
  await page.reload();
  await expect(page.locator("#q1_1")).toHaveValue("typed in another tab");
  await expect(page.locator(".suggestion .pick").nth(1)).toHaveAttribute("aria-checked", "true");
  let asked = "";
  page.on("dialog", (d) => {
    asked = d.message();
    return d.accept();
  });
  await page.getByRole("button", { name: "Use this answer" }).click();
  await expect.poll(() => planner.project.answers.q1_1?.text).toBe("Bats");
  expect(asked).toContain("typed in another tab");
});

test("a conversation name that was not saved is still there", async ({ planner, page }) => {
  await planner.openPaper();
  const { title } = planner.threads()[0]!;
  const rename = () => planner.row(title).getByRole("button", { name: title, exact: true }).dblclick();
  const name = box(page, "Conversation name");
  await page.route("**/threads/*", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  await rename();
  await name.fill("Kept name");
  await name.press("Enter");
  await expect(page.locator(".toast")).toBeVisible();
  await rename();
  await expect(name).toHaveValue("Kept name");
  await name.press("Escape");
  await rename();
  await expect(name).toHaveValue(title);
  await name.fill("Kept name");
  await name.press("Enter");
  await page.unrouteAll();
  await page.reload();
  await expect.poll(() => planner.threads()[0]!.title).toBe("Kept name");
});

test("two choices for one setting are saved in the order they were made", async ({ planner, page }) => {
  await planner.openPaper();
  const venue = page.getByRole("combobox", { name: "Venue" });
  const paper = await hold(page, "**/api/projects/*", "PATCH");
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH") sent.push(`${planner.project.venue}, then ${r.postDataJSON().venue}`);
  });
  await venue.selectOption("acl");
  await expect.poll(() => paper.held.length).toBe(1);
  await venue.selectOption("emnlp");
  await paper.release();
  await expect.poll(() => planner.project.venue).toBe("emnlp");
  expect(sent).toEqual(["neurips, then acl", "acl, then emnlp"]);
});
