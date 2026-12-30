import { expect, test } from "./fixtures.ts";

test("only agents and permissions that can work are offered", async ({ planner, page }) => {
  await planner.openPaper();
  planner.claude.access = ["read", "ask", "full"];
  planner.codex.access = ["ask", "edits"];
  await page.reload();
  await page.getByRole("button", { name: /^Permissions/ }).click();
  const permissions = page.getByRole("menuitemradio");
  await expect(permissions).toHaveText([/^Read only/, /^Supervised/, /^Full access/]);

  const picker = page.getByRole("dialog", { name: "Model for Moderator" });
  const codex = picker.getByRole("button", { name: "codex", exact: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Default model/ }).click();
  await expect(picker.getByRole("button", { name: "claude", exact: true })).toBeVisible();
  await expect(codex).toHaveCount(0);
  await expect(picker.getByText("Not listed: codex. It does not offer Read only.")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Permissions/ }).click();
  await permissions.filter({ hasText: "Supervised" }).click();
  await page.getByRole("button", { name: /Default model/ }).click();
  await expect(codex).toBeVisible();
  await expect(picker.getByText("Not listed")).toHaveCount(0);

  await planner.goto("team");
  await expect(page.getByLabel("Harness for Reviewer 1").getByRole("option")).toHaveText(["claude"]);
  await expect(page.getByLabel("Harness for Writer").getByRole("option")).toHaveText(["codex"]);
});

test("the app opens before its agents answer, and a problem can be checked again", async ({ planner, page }) => {
  let answer = (_: { version: string; models: { id: string; name: string }[] }) => {};
  planner.claude.check = () =>
    new Promise((resolve) => {
      answer = resolve;
    });
  planner.codex.check = () => Promise.reject(new Error("codex is not signed in."));
  planner.app.agents.checkAgain("claude");
  planner.app.agents.checkAgain("codex");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Start a paper" })).toBeVisible();
  await expect(page.getByText("claude checking…")).toBeVisible();
  await expect(page.getByText("codex: codex is not signed in.")).toBeVisible();
  answer({ version: "1", models: [{ id: "big", name: "Big model" }] });
  await expect(page.getByText("claude checking…")).toHaveCount(0);

  planner.claude.check = () => Promise.resolve({ version: "2", models: [{ id: "big", name: "Bigger model" }] });
  planner.codex.check = () => Promise.resolve({ version: "1", models: [] });
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("not signed in")).toHaveCount(0);

  await planner.openPaper();
  await page.getByRole("button", { name: /Default model/ }).click();
  await expect(page.getByRole("button", { name: /^Bigger model/ })).toBeVisible();
});

test("an agent installed while the app runs joins the team after a check", async ({ planner, page }) => {
  planner.codex.path = "";
  await page.reload();
  await expect(page.getByText("codex: Install it. Then check again.")).toBeVisible();
  await planner.openPaper();
  await planner.goto("team");
  await expect(page.getByLabel("Harness for Advisor 2")).toHaveValue("claude");
  await page.goto(`${planner.url}/#/`);
  planner.codex.path = "/fake";
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("Then check again.")).toHaveCount(0);
  await planner.goto("team");
  await expect(page.getByLabel("Harness for Advisor 2")).toHaveValue("codex");
});
