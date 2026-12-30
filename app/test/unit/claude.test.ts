import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Claude } from "../../server/harness/claude.ts";
import { Store } from "../../server/paper/store.ts";
import { Room } from "../../server/room/room.ts";
import { defaultTeam } from "../../server/team/team.ts";
import { tempHome } from "../helpers.ts";

process.env.RPP_CLAUDE_PATH = resolve(import.meta.dirname, "../fakes/claude.ts");

test("Claude Code keeps a reviewer inside its folder, whatever the author's settings allow", async () => {
  const store = new Store(tempHome());
  const log = join(mkdtempSync(join(store.home, "log-")), "log");
  process.env.RPP_FAKE_LOG = log;
  const settings = { team: defaultTeam(["claude"]), rules: { every: {}, venues: {} }, favourites: [] };
  const room = new Room(store, [new Claude()], () => settings);
  const { id } = store.create("T", "iclr");
  const permissionsOf = async (role: string) => {
    writeFileSync(log, "");
    await room.send(id, room.threads.list(id)[0]!.id, role, "hello");
    const { args: argv } = JSON.parse(readFileSync(log, "utf8").split("\n")[0]!) as { args: string[] };
    const given =
      argv.find((a) => a.startsWith("--settings="))?.slice(11) ?? argv[argv.indexOf("--settings") + 1] ?? "";
    return (JSON.parse(given) as { permissions: Record<string, unknown> }).permissions;
  };
  const reviewer = await permissionsOf("reviewer-1");
  assert.equal(reviewer.blockReadsOutsideWorkingDirectories, true);
  assert.ok((reviewer.workingDirectoriesExclude as string[]).includes(store.home));
  assert.equal((await permissionsOf("writer")).blockReadsOutsideWorkingDirectories, undefined);
});
