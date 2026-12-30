import { expect } from "@playwright/test";
import { runFeature } from "./feature.ts";

const file = "paper/outline.md";
await runFeature({
  id: "13-permissions",
  title: "Outline permissions",
  camera: { viewport: { width: 708, height: 700 }, crop: { width: 708, height: 510 } },
  track:
    "WEBVTT\n\n00:00:00.000 --> 00:00:03.500\nChoose Supervised so the writer asks before changing files.\n\n00:00:03.500 --> 00:00:08.500\nRead the request, then allow this one edit.\n",
  async record({ page, store, paperId, agent, shot }) {
    await page.locator(".room").waitFor();
    const close = page.getByRole("button", { name: "Close the side panel" });
    if (await close.isVisible()) await close.click();
    const room = page.locator(".talk");
    await room.getByRole("tab", { name: "Writer", exact: true }).click();
    agent.script = async (turn) => {
      if (!(await turn.approve({ title: "Edit the outline", detail: file }))) return "I left the outline unchanged.";
      store.write(
        paperId,
        file,
        "# Translation experiments\n\nCompare BLEU and estimated training costs in Table 2.\n",
      );
      return "I saved the translation experiment heading in outline.md.";
    };
    const permission = room.getByRole("button", { name: /^Permissions:/ });
    const camera = { x: 354, y: 445 };
    const box = room.getByRole("textbox", { name: "Message Writer" });
    await box.fill("Add a heading for the translation experiments.");
    await shot.frame(0.95, permission, { focus: camera, click: true });
    await permission.click();
    const supervised = page.getByRole("menuitemradio", { name: /^Supervised/ });
    await supervised.hover();
    await expect.poll(() => supervised.evaluate((el) => el.matches(":hover"))).toBe(true);
    await shot.frame(1.45, supervised, { focus: camera, click: true });
    await supervised.click();
    await expect(permission).toHaveAccessibleName("Permissions: Supervised");
    const send = room.getByRole("button", { name: "Send", exact: true });
    await shot.frame(0.95, send, { focus: camera, click: true });
    await send.click();
    const request = room.getByRole("alertdialog", { name: "Edit the outline" });
    await expect(request).toContainText(file);
    const allow = request.getByRole("button", { name: "Allow once", exact: true });
    await shot.frame(2.4, allow, { focus: camera, poster: true, click: true });
    await allow.click();
    const reply = room.getByText("I saved the translation experiment heading in outline.md.", { exact: true });
    await expect(reply).toBeVisible();
    await shot.frame(1.9, reply, { focus: camera });
    shot.loop(0.85);
  },
});
