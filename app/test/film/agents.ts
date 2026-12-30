import { Fake } from "../helpers.ts";

const agents = {
  claude: { name: "Claude Code", model: { id: "opus", name: "Claude Opus (latest)" } },
  codex: { name: "Codex", model: { id: "gpt-6.3-astra", name: "GPT-6.3 Astra" } },
  kiro: { name: "Kiro", model: { id: "claude-sonnet-5.6", name: "claude-sonnet-5.6" } },
};
export class DemoAgent extends Fake {
  override readonly name: string;
  readonly model: { id: string; name: string };
  constructor(id: keyof typeof agents) {
    super(id);
    this.name = agents[id].name;
    this.model = agents[id].model;
  }
  override async check() {
    return { version: "demo", models: [this.model] };
  }
}
