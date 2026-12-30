import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Planner } from "./fixtures.ts";
import { expect, test } from "./fixtures.ts";

function forgetConfirmations({ project, app }: Planner) {
  delete project.aiPolicy;
  app.store.save(project);
}

test("the author confirms the venue's AI policy before the writer starts", async ({ planner, page }) => {
  await planner.openPaper();
  forgetConfirmations(planner);
  await planner.pickTask("Draft the paper", /^New conversation/);
  await expect(planner.box("Writer")).toBeFocused();
  await planner.box("Writer").press("Enter");

  const dialog = page.getByRole("dialog", { name: "Check the AI policy of NeurIPS" });
  await expect(dialog.getByRole("link", { name: /NeurIPS/ })).toHaveAttribute("href", /^https:\/\/neurips\.cc\//);
  await expect(dialog.getByRole("button", { name: "Continue" })).toBeDisabled();
  await expect(dialog.getByRole("checkbox")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  expect(planner.claude.turns).toHaveLength(0);

  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("ok", { exact: true })).toBeVisible();

  await planner.say("And the abstract", "Writer");
  await expect.poll(() => planner.claude.turns.length).toBe(2);
  await expect(dialog).toHaveCount(0);
});

test("the author can put the PDF build off, and is asked again for another venue", async ({ planner, page }) => {
  await planner.openPaper();
  forgetConfirmations(planner);
  const file = join(planner.app.store.dir(planner.id), "paper", "main.tex");
  writeFileSync(file, "\\documentclass{article}\\begin{document}Birds\\end{document}");
  await planner.goto("files");
  await page.reload();
  const build = page.getByRole("button", { name: "Build the PDF" }).first();
  await build.click();
  const dialog = page.getByRole("dialog", { name: "Check the AI policy of NeurIPS" });
  await dialog.getByRole("button", { name: "Not now" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(build).toBeVisible();
  expect(planner.app.room.builds.state(planner.id).last).toBeUndefined();

  await page.getByRole("combobox", { name: "Venue" }).selectOption("arxiv");
  await build.click();
  const other = page.getByRole("dialog", { name: "Check the AI policy of arXiv" });
  await expect(other).toContainText("If you will also submit to a conference or journal");
  await other.getByRole("checkbox").check();
  await other.getByRole("button", { name: "Continue" }).click();
  await expect.poll(() => planner.app.room.builds.state(planner.id).last?.status).toBe("done");
});
