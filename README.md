# Research Paper Planner

An open-source app where AI agents help you plan, draft and review a research paper. It runs on your own computer with the agents you already have. You answer 49 questions about your argument, and your agents draft LaTeX from the answers you accept.

![Two advisors on different agents answer the same question side by side](site/media/clips/02-advisors-light.webp)

## What you need

- [Node.js](https://nodejs.org) 22.18 or later
- At least one of these agents, already signed in: [Claude Code](https://claude.com/product/claude-code), [Codex](https://github.com/openai/codex), [Kiro](https://kiro.dev/cli) or [Antigravity](https://antigravity.google)
- Optional: TeX Live, Tectonic or Docker, to [build the PDF](https://anubhavshrimal.github.io/research-paper-planner/site/docs/write.html#pdf)

## Run it

```bash
git clone https://github.com/anubhavshrimal/research-paper-planner.git
cd research-paper-planner/app
npm install
npm start
```

Open the link that the terminal prints. It contains your access key. To look around first, select **Open the example** on the start page. It follows the published paper *Attention Is All You Need*. The original authors did not write or endorse the example.

You can also fill in the [questionnaire online](https://anubhavshrimal.github.io/research-paper-planner/questionnaire.html), without an account or an agent, and import your answers later.

## What it does

- **Plan:** a moderator talks through the questions with you, and advisors on different agents give separate opinions. Nothing is saved as your answer until you accept it.
- **Find related work:** search OpenAlex, Semantic Scholar and arXiv, and check your citations.
- **Write:** draft sections, tables and plots in LaTeX from your answers and your data.
- **Read the PDF:** build it in the app, beside your files. An error opens the line that caused it.
- **Review:** fresh reviewers judge a copy of the paper, without your notes or chats.
- **Stay in control:** choose the agent, model and permission for each role. Ask in a side chat, or go back to an earlier message and restore the files.
- **Set your own rules:** add writing rules for every paper, a venue or one paper.

Papers are plain folders on your computer, and the app collects nothing. What you share with an agent goes to its provider and counts toward your plan. Agents make mistakes, so check every claim, number and citation before you submit.

**[Read the docs](https://anubhavshrimal.github.io/research-paper-planner/site/docs/index.html)** for every feature, [permissions](https://anubhavshrimal.github.io/research-paper-planner/site/docs/agents.html#permissions), [files and privacy](https://anubhavshrimal.github.io/research-paper-planner/site/docs/files.html), [settings](https://anubhavshrimal.github.io/research-paper-planner/site/docs/index.html#settings), and [problems and fixes](https://anubhavshrimal.github.io/research-paper-planner/site/docs/problems.html).

## Work on the code

Run these in `app/`:

```bash
npx playwright install chromium-headless-shell   # once
npm run dev      # rebuilds the interface as you edit
npm run check    # lint, types, server tests and browser tests
```

- [AGENTS.md](AGENTS.md) has the rules of the code, the folders and the other test commands. It is for people and coding agents.
- [docs/architecture.md](docs/architecture.md) explains how the app is built.
- [docs/adding-an-agent.md](docs/adding-an-agent.md) explains how to add an agent.

Contributions are welcome.

## Credits

- The questions and guidance come from Michael Black's [Writing a good scientific paper](https://medium.com/@black_51980/writing-a-good-scientific-paper-c0f8af480c91).
- `spawnAgent` in `app/server/harness/process.ts` is adapted from [T3 Code](https://github.com/pingdotgg/t3code) (MIT License, Copyright (c) 2026 T3 Tools Inc.).

## License

[MIT](LICENSE)
