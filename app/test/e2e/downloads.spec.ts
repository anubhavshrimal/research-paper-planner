import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures.ts";

test("answers leave the website as Markdown and on paper", async ({ site, page }) => {
  await page.goto(`${site}/questionnaire.html`);
  await page.getByRole("textbox", { name: "Working title" }).fill("Night birds");
  await page.getByRole("textbox", { name: /^1\.1\D/ }).fill("Birds are hard to hear");
  await page.getByText("Download", { exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Markdown", exact: true }).click(),
  ]);
  const text = readFileSync(await file.path(), "utf8");
  expect(text).toMatch(/^# Night birds\n[\s\S]*\*\*1\.1 .+\*\*\n\nBirds are hard to hear\n/);
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "Night birds" })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: "Birds are hard to hear" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Working title" })).toBeHidden();
});
