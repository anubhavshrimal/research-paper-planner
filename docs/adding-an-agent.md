# Add an agent

The app can run any agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), version 1, over stdin and stdout. `app/server/harness/acp.ts` handles the protocol. Each agent has a small profile file with what is different about it.

## Steps

1. Add an ID to `HARNESS_IDS` in `app/model.ts`.
2. Write `app/server/harness/<agent>.ts`. Export an `AcpProfile`. `antigravity.ts` is the smallest example, and `kiro.ts` is a full one.
3. Add `new Acp(<agent>, tools)` to the list in `app/server/http/app.ts`.
4. Add the agent to the README, `index.html` and the docs (`site/docs/`).
5. Test it: `npm test`, then `npm run test:live -- <agent>`.

The first team uses only agents with `read` in `access`.

## The profile

| Field | Contents |
|---|---|
| `name`, `hint`, `signIn` | What the author sees, how to install the agent, and how to sign in |
| `program`, `pathVariable` | The program to run, and the environment variable that replaces it |
| `access` | The permissions the agent can keep to |
| `oldest` | The oldest version that keeps to the permissions. The app sends nothing to an older one. |
| `canConfine` | Whether a reviewer can be kept from reading outside its folder |
| `defaultModel` | The name that stands for "Default model", if the agent has one |
| `check` | Returns the version and models. Throws an error with the fix if the agent cannot start or is signed out. |
| `env` | Environment variables for every command of the agent |
| `setUp` | The arguments, mode and options for one turn. Throws an error if the paper's folder would make the agent act without asking. |
| `decide` | Answers a request that the author need not see, such as one for the app's own tools. Returns nothing if the author must decide. |
| `areToolsReady` | How the agent says that it has connected to the app's tools. Without it, the app does not wait for them. |
| `cursorOf`, `forkAt` | How to name a message, and how to branch after it. Without them, a fork starts from the written conversation. |

## Permissions

List a permission in `access` only if you have seen the agent keep to it. The app hides every other permission from the author, and refuses a turn that has one.

**Read only is the strict one.** The agent itself must block writing and commands. It is not enough that the app refuses permission requests, because a rule that the author saved earlier can let the agent act without a request. A reviewer needs `read` and `canConfine`.

Before you set these two, ask the agent as a reviewer to:

- create a file with every tool it has
- open, list and search files outside its folder, also through a link
- write a file in a conversation that could edit one message earlier

For the other permissions, look for what the agent runs without a request: saved rules, and hooks or settings in the paper's folder. If an agent that may edit can write such a file, it can give itself commands. `antigravity.ts` shows how to close that.

`acp.ts` enforces these rules for every agent:

- It sends no prompt until the agent confirms the mode and options from `setUp`. It ends the turn if they change later.
- It never picks an "always" answer, because that would outlast the turn.
- It refuses every request in Read only, except those that `decide` allows. It refuses every request of a reviewer.
- It looks a conversation up before it continues it. If the conversation is gone, the app starts a new one with the text so far.

In `decide`, trust only fields that the agent program fills in. A title comes from the model, so it proves nothing.
