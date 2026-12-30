import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { isDeepStrictEqual } from "node:util";
import type { Settings, SettingsChange } from "../../model.ts";
import { ChangedError, UserError } from "../errors.ts";
import { Acp } from "../harness/acp.ts";
import { Agents } from "../harness/agents.ts";
import { antigravity } from "../harness/antigravity.ts";
import { Claude } from "../harness/claude.ts";
import { Codex } from "../harness/codex.ts";
import { kiro } from "../harness/kiro.ts";
import type { Harness, ToolAccess } from "../harness/types.ts";
import { changeRule } from "../paper/guides.ts";
import { Store } from "../paper/store.ts";
import { Room } from "../room/room.ts";
import { checkSettings, defaultTeam } from "../team/team.ts";
import { createApi } from "./api.ts";
import { serveApp } from "./files.ts";
import { guard, guardTools, readKey } from "./guard.ts";
import { ToolServer } from "./mcp.ts";
import { HttpError, send } from "./respond.ts";

interface AppOptions {
  store?: Store;
  harnesses?: Harness[];
}

function statusOf(error: unknown) {
  if (error instanceof HttpError) return error.status;
  return error instanceof UserError || error instanceof URIError ? 400 : 500;
}

export function createApp({ store = new Store(), ...options }: AppOptions = {}) {
  let port = 0;
  const key = readKey(store.home);
  const toolServer = new ToolServer();
  const tools: ToolAccess = (turn) => toolServer.open(turn, port);
  const harnesses = options.harnesses ?? [
    new Claude(),
    new Codex(tools),
    new Acp(kiro(store.home), tools),
    new Acp(antigravity, tools),
  ];

  const agents = new Agents(harnesses);
  const firstSettings = (): Settings => ({
    team: defaultTeam(
      agents
        .list()
        .filter((a) => a.path && a.access.includes("read"))
        .map((a) => a.id),
    ),
    rules: { every: {}, venues: {} },
    favourites: [],
  });
  let saved = store.readSettings();
  let unsaved = firstSettings();
  const settings = {
    current: () => saved ?? unsaved,
    /** Until the author saves a team, the team follows what is installed. */
    refresh() {
      unsaved = firstSettings();
      return this.current();
    },
    change({ team, rule, favourite }: SettingsChange) {
      const before = this.current();
      const isExpected = [team?.base, team?.roles].some(
        (roles) => JSON.stringify(roles) === JSON.stringify(before.team),
      );
      if (team && saved && !isExpected) throw new ChangedError(before.team);
      const { every, venues } = before.rules;
      const venue = rule?.venue;
      const others = before.favourites.filter((key) => key !== favourite?.key);
      const wanted = checkSettings({
        team: team?.roles ?? before.team,
        rules: {
          every: rule && !venue ? changeRule(every, rule) : every,
          venues: rule && venue ? { ...venues, [venue]: changeRule(venues[venue] ?? {}, rule) } : venues,
        },
        favourites: favourite?.isOn ? [...others, favourite.key] : others,
      });
      const isTeamChanged = !isDeepStrictEqual(wanted.team, before.team);
      if (isTeamChanged && room.chats.busy())
        throw new UserError("Someone is still replying. Save the team again when they finish.");
      saved = wanted;
      store.writeSettings(saved);
      // Rules are part of what an agent is told when its conversation opens. Favourites are not.
      if (isTeamChanged || !isDeepStrictEqual(wanted.rules, before.rules))
        for (const harness of harnesses) harness.reset();
      return saved;
    },
  };
  const room = new Room(store, harnesses, settings.current);
  const api = createApi({ store, room, agents, settings });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/mcp") {
      guardTools(req);
      return toolServer.handle(req, res);
    }
    if (!guard(req, res, url, key, port)) return;
    if (url.pathname.startsWith("/api/")) return api(req, res, url);
    if (req.method !== "GET") throw new HttpError(405, "Not supported.");
    serveApp(res, decodeURIComponent(url.pathname));
  }

  const server = createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    handle(req, res).catch((error: Error) => {
      const status = statusOf(error);
      if (status === 500) console.error(error);
      if (res.headersSent) return void res.end();
      const message = status === 500 ? "Something went wrong. The terminal has the details." : error.message;
      if (/^\/(api\/|mcp$)/.test(req.url ?? "")) return send(res, { error: message }, status);
      res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(message);
    });
  });
  server.requestTimeout = 0;

  return {
    server,
    store,
    room,
    key,
    agents,
    listen: (wanted: number) =>
      new Promise<number>((resolve, reject) => {
        server.once("error", reject);
        server.listen(wanted, "127.0.0.1", () => {
          port = (server.address() as AddressInfo).port;
          resolve(port);
        });
      }),
    close: () => {
      const buildsStopped = room.stopAll();
      for (const harness of harnesses) harness.stop();
      server.closeAllConnections();
      server.close();
      return buildsStopped;
    },
  };
}
