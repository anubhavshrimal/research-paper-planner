import { TASKS } from "../../server/team/tasks.ts";
import { expect, test } from "./fixtures.ts";

const visible = TASKS.filter((t) => !t.hidden);

for (const [group, tasks] of Object.entries(Object.groupBy(visible, (t) => t.group))) {
  for (const view of ["Chat", "Side by side"]) {
    for (const place of ["Main thread", "New conversation"]) {
      test(`every task in ${group} waits as a chip in ${place}, in ${view} view`, async ({ planner, page }) => {
        await planner.openExample();
        await page.getByRole("button", { name: view, exact: true }).click();
        for (const task of tasks ?? []) {
          await planner.pickTask(task.title, new RegExp(`^${place}`));
          const chip = planner.chips.filter({ hasText: task.title });
          await expect(chip).toHaveCount(1);
          await expect(chip).toBeInViewport();
          await expect(page.locator(".composer").filter({ hasText: task.title }).getByRole("textbox")).toBeFocused();
          await chip.getByRole("button", { name: "Do not start this" }).click();
        }
        expect(planner.claude.turns.length + planner.codex.turns.length).toBe(0);
      });
    }
  }
}

test("a task opens in a side chat, starts with Enter, and takes a note along", async ({ planner, page }) => {
  await planner.openExample();
  await planner.goto("tasks");
  await planner.task("Deep research").getByRole("button", { name: "Open", exact: true }).click();
  await expect(planner.panel.locator(".chip")).toHaveText(/Deep research/);
  await planner.panel.getByRole("textbox", { name: "Message Literature explorer" }).fill("only bats");
  await page.keyboard.press("Enter");
  await expect(planner.panel.getByText("only bats")).toBeVisible();
  await expect(planner.panel.getByText("ok", { exact: true })).toBeVisible();
  expect(planner.codex.turns[0]?.prompt).toMatch(/deep literature search[\s\S]*My note: only bats/);
});

test("the same task again returns to the side chat that still waits", async ({ planner }) => {
  await planner.openExample();
  const before = planner.threads().length;
  for (let i = 0; i < 2; i++) {
    await planner.goto("tasks");
    await planner.task("Outline").getByRole("button", { name: "Open", exact: true }).click();
    await expect(planner.panel.locator(".chip")).toHaveText(/Outline/);
  }
  expect(planner.threads().length).toBe(before + 1);
});

test("a fresh review never gets what the author typed", async ({ planner, page }) => {
  await planner.openExample();
  await planner.pickTask("Fresh review", /^Main thread/);
  await planner.box("Reviewer 1").fill("please be kind");
  await page.keyboard.press("Enter");
  await expect.poll(() => planner.claude.turns.length + planner.codex.turns.length).toBe(2);
  for (const turn of [...planner.claude.turns, ...planner.codex.turns]) expect(turn.prompt).not.toContain("kind");
  await expect(planner.box("Reviewer 1")).toHaveValue("please be kind");
});

test("questions become chips too", async ({ planner }) => {
  await planner.openPaper();
  await planner.goto("questions");
  await planner.choosePlace("Discuss with the team", /^Main thread/);
  await expect(planner.chips).toHaveText(/Discuss 1\.1/);
  await planner.goto("questions");
  await planner.choosePlace("Start a task", /^New conversation/);
  await expect(planner.chips).toHaveText(/Draft these answers \(5\)/);
});

test("closing a pane keeps it closed until a task needs it again", async ({ planner, page }) => {
  await planner.openExample();
  planner.app.room.threads.create(planner.id, "Another");
  await page.getByRole("button", { name: "Side by side", exact: true }).click();
  const explorer = page.locator(".pane").filter({ has: page.getByText("Literature explorer", { exact: true }) });
  const pick = () => planner.pickTask("Deep research", /^Main thread/);
  await pick();
  await expect(explorer).toBeVisible();
  await page.getByRole("button", { name: "Hide Literature explorer" }).click();
  await expect(explorer).toHaveCount(0);
  await planner.row("Another").getByRole("button", { name: "Another", exact: true }).click();
  await expect(page.locator(".threadname")).toHaveText("Another");
  await planner.row("Main thread").getByRole("button", { name: "Main thread", exact: true }).click();
  await expect(page.locator(".threadname")).toHaveText("Main thread");
  await expect(explorer).toHaveCount(0);
  await pick();
  await expect(explorer).toBeVisible();
});

test("the message box gets the cursor however slowly the conversation loads", async ({ planner, page }) => {
  await planner.openExample();
  await page.route(/\/threads\/[^/]+$/, async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await planner.pickTask("Deep research", /^New conversation/);
  await expect(planner.chips).toHaveText(/Deep research/);
  await expect(planner.box("Literature explorer")).toBeFocused();
});

test("a slow conversation does not take the cursor from the author", async ({ planner, page }) => {
  await planner.openExample();
  await page.route(/\/threads\/[^/]+$/, async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await planner.pickTask("Deep research", /^New conversation/);
  await expect(page).toHaveURL(/\/room\//);
  const title = page.getByRole("textbox", { name: "Paper title" });
  await title.click();
  await title.fill("Bird calls");
  await expect(planner.chips).toHaveText(/Deep research/);
  await expect(planner.box("Literature explorer")).toBeVisible();
  await page.keyboard.type(" at night");
  await expect(title).toHaveValue("Bird calls at night");
  await expect(planner.box("Literature explorer")).toHaveValue("");
});
