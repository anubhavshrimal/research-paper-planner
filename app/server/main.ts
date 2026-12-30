import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./http/app.ts";
import { Store } from "./paper/store.ts";

const store = new Store();

// Two copies of the app would overwrite each other's changes.
const lock = join(store.home, "running.pid");
const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};
for (let tries = 0; ; tries++) {
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
    break;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const pid = Number(readFileSync(lock, "utf8"));
    if (tries > 0 || (pid && running(pid))) {
      console.error(
        `The app is already running for ${store.home} (process ${pid}). Close it first.\nIf it is not running, delete ${lock} and try again.`,
      );
      process.exit(1);
    }
    rmSync(lock, { force: true });
  }
}
process.on("exit", () => rmSync(lock, { force: true }));

const app = createApp({ store });
const wanted = Number(process.env.PORT ?? 4310);
const port = await app.listen(wanted).catch((error: NodeJS.ErrnoException) => {
  if (error.code !== "EADDRINUSE") throw error;
  console.error(`Port ${wanted} is in use. The app may already be running. To use another port: PORT=4311 npm start`);
  process.exit(1);
});
const link = `http://127.0.0.1:${port}/?key=${app.key}`;
console.log(
  `\nResearch Paper Planner is ready:\n\n  ${link}\n\nProjects are saved in ${app.store.home}\nPress Ctrl+C to stop.\n`,
);

const opener = {
  darwin: "open",
  win32: "explorer",
  linux: process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? "xdg-open" : "",
}[process.platform as string];
if (opener && !process.env.RPP_NO_OPEN)
  spawn(opener, [link], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
// Stopping a build in Docker takes up to three tries of 11 seconds.
const CLOSE_LIMIT = 35_000;
let isClosing = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    // npm can pass on the same Ctrl+C a second time.
    if (isClosing) return;
    isClosing = true;
    const closed = Promise.all([app.close(), wait(300)]);
    void Promise.race([closed, wait(CLOSE_LIMIT)]).then(() => process.exit(0));
  });
}
