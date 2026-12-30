// From app/: node test/film/guides.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { middle, runFeature } from "./feature.ts";

const rule = "Name the single-model baseline beside each training-cost estimate.";
await runFeature({
  id: "14-guides",
  title: "Translation results",
  camera: { viewport: { width: 1120, height: 760 }, crop: { width: 644, height: 468 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nEdit the writing rule for this paper.\n\n00:00:04.000 --> 00:00:08.000\nSave it to the guide the writer receives.\n",
  async record({ page, store, paperId, threadId, agent, shot }) {
    await page.locator(".side .pages").getByRole("button", { name: "Guides" }).click();
    const scope = page.getByRole("button", { name: /^This paper/ });
    await scope.click();
    const editor = page.getByRole("textbox", { name: "Your rules: General writing, This paper" });
    const save = page.getByRole("button", { name: "Save", exact: true });
    const saved = page.locator(".levels .pre");
    const before = store.get(paperId).rules.general;
    if (!before) throw Error("The example is missing its writing rule.");
    await expect(editor).toHaveValue(before);
    const heading = page.getByRole("heading", { name: "General writing", exact: true });
    await heading.evaluate((n) => n.scrollIntoView({ block: "start" }));
    const headerBox = await heading.boundingBox();
    if (!headerBox) throw Error("Missing guide heading.");
    const field = await middle(editor);
    const anchor = { x: field.x, y: headerBox.y + 234 - 12 };
    const box = await editor.boundingBox();
    if (!box) throw Error("Missing rule editor.");
    const edit = { x: box.x + 86, y: box.y + 14 };
    await shot.frame(1.25, scope, { focus: anchor });
    await editor.focus();
    await shot.frame(0.55, edit, { focus: anchor, click: true });
    await editor.fill("");
    for (const text of ["Name the single-model ", "baseline beside each ", "training-cost estimate."]) {
      await editor.pressSequentially(text);
      await shot.frame(0.45, edit, { focus: anchor });
    }
    await expect(save).toBeEnabled();
    await shot.frame(0.85, save, { focus: anchor, click: true });
    await save.click();
    await expect(saved).toHaveText(rule);
    await expect(save).toBeDisabled();
    expect(store.get(paperId).rules.general).toBe(rule);
    expect(readFileSync(join(store.dir(paperId), "guides", "writing.md"), "utf8")).toContain(
      `## For this paper\n${rule}`,
    );
    const evidence = await middle(saved);
    const savedBox = await saved.boundingBox();
    if (!savedBox || savedBox.y + savedBox.height > anchor.y + 234 - 4)
      throw Error("Writer preview falls below the frame.");
    await shot.frame(3.2, { x: evidence.x, y: evidence.y + 26 }, { focus: anchor, poster: true });
    await shot.loop(0.8);

    await page.goto(new URL(`#/${paperId}/room/${threadId}`, page.url()).href);
    const panelClose = page.getByRole("button", { name: "Close the side panel", exact: true });
    if (await panelClose.isVisible()) await panelClose.click();
    await page.locator(".talk").getByRole("tab", { name: "Writer", exact: true }).click();
    agent.script = (turn) =>
      turn.system.includes(rule)
        ? "The base Transformer used 3.3 × 10¹⁸ estimated training operations. Single-model ConvS2S used 9.6 × 10¹⁸ (Table 2)."
        : "No rule supplied.";
    const writer = page.getByRole("textbox", { name: "Message Writer", exact: true });
    await writer.fill("Compare the training costs using my writing rule.");
    await writer.press("Enter");
    await expect(page.locator(".talk .bubble").filter({ hasText: "Single-model ConvS2S used" })).toBeVisible();
    expect(agent.turns.at(-1)?.system).toContain(rule);
  },
});
