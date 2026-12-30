import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { runFeature } from "./feature.ts";

const file = "paper/sections/introduction.tex";
const ask = "Put the English-to-German task first.";
const done = "I revised introduction.tex. The opening now leads with the translation task.";
await runFeature({
  id: "12-go-back",
  title: "Revise the opening",
  camera: { viewport: { width: 708, height: 752 }, crop: { width: 708, height: 560 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:04.500\nThe writer revises introduction.tex. Choose Edit from here to see which file changed.\n\n00:00:04.500 --> 00:00:08.750\nRestore the file and return the request to the message box. Undo brings the revision back.\n",
  async record({ page, store, paperId, agent, shot }) {
    const room = page.locator(".talk"),
      close = page.getByRole("button", { name: "Close the side panel", exact: true });
    await page.locator(".room").waitFor();
    if (await close.isVisible()) await close.click();
    await room.getByRole("tab", { name: "Writer", exact: true }).click();
    const read = () => readFileSync(store.filePath(paperId, file), "utf8");
    const original = read(),
      edit = original.replace(
        "The big Transformer scored 28.4 BLEU on WMT 2014 English-to-German translation.",
        "On WMT 2014 English-to-German translation, the big Transformer scored 28.4 BLEU.",
      );
    expect(edit).not.toBe(original);
    agent.script = () => {
      store.write(paperId, file, edit);
      return done;
    };
    const box = room.getByRole("textbox", { name: "Message Writer" });
    await box.fill(ask);
    const send = room.getByRole("button", { name: "Send", exact: true });
    const camera = { x: 354, y: 452 };
    await shot.frame(0.85, send, { focus: camera, click: true });
    await send.click();
    const reply = room.getByText(done, { exact: true });
    await expect(reply).toBeVisible();
    expect(read()).toBe(edit);
    const message = room.locator(".bubble.mine").filter({ hasText: ask });
    await message.hover();
    const pencil = message.getByRole("button", { name: "Edit from here" });
    await shot.frame(1.25, pencil, { focus: camera, click: true });
    await pencil.click();
    const dialog = page.getByRole("dialog", { name: "Edit from here?" });
    const restore = dialog.getByRole("button", { name: "Restore files and answers too" });
    await expect(restore).toBeEnabled();
    await expect(dialog).toContainText(file);
    await expect(dialog.getByRole("button", { name: "Go back and keep changes" })).toBeVisible();
    await shot.frame(2.4, restore, { focus: camera, click: true, poster: true });
    await restore.click();
    await expect(box).toHaveValue(ask);
    expect(read()).toBe(original);
    const undo = room.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeVisible();
    await shot.frame(2.3, undo, { focus: camera, click: true });
    await undo.click();
    await expect(reply).toBeVisible();
    expect(read()).toBe(edit);
    await shot.frame(1.25, message, { focus: camera });
    shot.loop(0.7);
  },
});
