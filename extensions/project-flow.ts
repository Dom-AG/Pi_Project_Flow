import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { homedir } from "node:os";
import { complete, Type } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

type Thinking = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

type MemoryConfig = {
  planningModel: { provider: string; model: string; thinking: Thinking };
  buildModel: { provider: string; model: string; thinking: Thinking };
  executionModel?: { provider: string; model: string; thinking: Thinking }; // legacy config key
  memoryModel: { provider: string; model: string; thinking: Thinking };
  autoSave: boolean;
};

const DEFAULT_CONFIG: MemoryConfig = {
  planningModel: { provider: "openai-codex", model: "gpt-5.5", thinking: "medium" },
  buildModel: { provider: "openai-codex", model: "gpt-5.5", thinking: "medium" },
  memoryModel: { provider: "openai-codex", model: "gpt-5.4-mini", thinking: "low" },
  autoSave: true,
};

const PLAN_TOOLS = ["read", "bash", "grep", "find", "ls", "plan_save", "web_search", "code_search", "fetch_content", "get_search_content"];
const EXEC_TOOLS = ["read", "bash", "edit", "write", "web_search", "code_search", "fetch_content", "get_search_content"];

function sh(cmd: string, cwd: string): string {
  try { return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10000 }).trim(); }
  catch { return ""; }
}

function projectRoot(cwd: string): string {
  return sh("git rev-parse --show-toplevel", cwd) || cwd;
}

function memoryDir(root: string): string { return join(root, ".pi", "memory"); }
function plansDir(root: string): string { return join(root, ".pi", "plans"); }
function sessionDir(root: string): string { return join(root, ".pi", "session"); }
function docsDir(root: string): string { return join(root, "docs"); }
function indexPath(root: string): string { return join(memoryDir(root), "INDEX.md"); }
function configPath(root: string): string { return join(memoryDir(root), "config.json"); }
function projectAgentsPath(root: string): string { return join(root, "AGENTS.md"); }
function globalAgentsPath(): string { return join(homedir(), ".pi", "agent", "AGENTS.md"); }

function ensureMemory(root: string): void {
  const dir = memoryDir(root);
  mkdirSync(join(dir, "modules"), { recursive: true });
  mkdirSync(join(dir, "errors"), { recursive: true });
  mkdirSync(join(dir, "sessions"), { recursive: true });
  // Legacy directories remain readable/writable for existing projects.
  mkdirSync(join(dir, "decisions"), { recursive: true });
  mkdirSync(join(dir, "learnings"), { recursive: true });
  mkdirSync(plansDir(root), { recursive: true });
  mkdirSync(sessionDir(root), { recursive: true });
  if (!existsSync(indexPath(root))) {
    writeFileSync(indexPath(root), `# Agent Memory Index\n\nTiny navigation map for agents. Keep concise. Link to module/feature notes.\n\n## Current project state\n- No memory captured yet.\n\n## Modules\n\n## Hot paths\n\n## Decisions\n\n## Learnings\n\n## Recent sessions\n\n`, "utf8");
  }
  if (!existsSync(configPath(root))) {
    writeFileSync(configPath(root), JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n", "utf8");
  }
}

function loadConfig(root: string): MemoryConfig {
  ensureMemory(root);
  try {
    const loaded = { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(configPath(root), "utf8")) };
    if (!loaded.buildModel && loaded.executionModel) loaded.buildModel = loaded.executionModel;
    return loaded;
  }
  catch { return DEFAULT_CONFIG; }
}

function today(): string { return new Date().toISOString().slice(0, 10); }
function timestamp(): string { return new Date().toISOString().replace(/[:.]/g, "-"); }
function slugify(s: string): string {
  return (s || "plan").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "plan";
}
function uniquePlanPath(root: string, title: string): string {
  ensureMemory(root);
  const base = `${today()}-${slugify(title)}`;
  let path = join(plansDir(root), `${base}.md`);
  let i = 2;
  while (existsSync(path)) path = join(plansDir(root), `${base}-${i++}.md`);
  return path;
}

function normalizePlanMarkdown(title: string, markdown: string): string {
  let body = markdown.trim();
  if (!/^---\n[\s\S]*?\n---/.test(body)) {
    body = `---\ntype: project-flow-plan\nversion: 1\nstatus: draft\ncreated: ${today()}\ntitle: ${title.replace(/\n/g, " ")}\n---\n\n${body}`;
  } else if (!/^---\n[\s\S]*type:\s*project-flow-plan[\s\S]*?\n---/.test(body)) {
    body = body.replace(/^---\n/, "---\ntype: project-flow-plan\nversion: 1\n");
  }
  if (!/^#\s+/m.test(body)) body += `\n\n# Plan: ${title}\n`;
  return body.trimEnd() + "\n";
}

function agentsInstructions(root: string): string {
  const project = projectAgentsPath(root);
  if (existsSync(project)) return `\n\n## AGENTS.md (project)\n${readFileSync(project, "utf8").slice(0, 12000)}`;
  const global = globalAgentsPath();
  if (existsSync(global)) return `\n\n## AGENTS.md (global)\n${readFileSync(global, "utf8").slice(0, 12000)}`;
  return "";
}

function ensurePiGitignore(root: string): boolean {
  const path = join(root, ".gitignore");
  const line = ".pi/";
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (existing.split(/\r?\n/).some(l => l.trim() === line)) return false;
  const prefix = existing && !existing.endsWith("\n") ? "\n" : "";
  appendFileSync(path, `${prefix}${line}\n`, "utf8");
  return true;
}

function extractBullets(text: string, keywords: RegExp, max = 40): string[] {
  return text.split(/\r?\n/)
    .filter(l => /^\s*(-|\d+\.)\s+/.test(l) && keywords.test(l))
    .map(l => l.trim())
    .slice(0, max);
}

function readMany(paths: string[], maxPerFile = 12000): string {
  return paths.filter(existsSync).map(p => `\n\n<!-- source: ${p} -->\n${readFileSync(p, "utf8").slice(0, maxPerFile)}`).join("\n");
}

function docInputs(root: string): { latest?: string; text: string; paths: string[] } {
  ensureMemory(root);
  const plans = listPlans(root).slice(0, 5);
  const memoryHits = sh("find .pi/memory -type f -name '*.md' | sort | head -50", root)
    .split("\n").filter(Boolean).map(p => join(root, p));
  const paths = [...plans, ...memoryHits, join(root, "README.md"), join(root, "ARCHITECTURE.md")];
  return { latest: plans[0], text: readMany(paths), paths };
}

function generateDocs(root: string, promoteLatestPlan = false): Record<string, string> {
  const { latest, text, paths } = docInputs(root);
  const date = today();
  const sourceList = paths.map(p => `- ${relative(root, p)}`).join("\n");
  const decisions = extractBullets(text, /decision|decided|use|chosen|recommend|AGENTS|subagent|plan_save|validation/i);
  const questions = extractBullets(text, /question|ambigu|open|todo|unclear|should|whether/i);
  const learnings = extractBullets(text, /learning|learned|gotcha|error|fix|race|drift|note/i);
  const roadmap = extractBullets(text, /phase|next|todo|planned|priority|implement|build|sync|doc/i);
  const latestPlanBlock = promoteLatestPlan && latest ? `\n\n## Promoted latest plan\n\nSource: ${relative(root, latest)}\n\n${readFileSync(latest, "utf8").slice(0, 16000)}\n` : "";

  return {
    "roadmap.md": `# Roadmap\n\nGenerated by Project Flow on ${date}.\n\n## Sources\n${sourceList}\n\n## Roadmap candidates\n${roadmap.length ? roadmap.join("\n") : "- No roadmap items detected yet."}${latestPlanBlock}\n`,
    "decisions.md": `# Decisions\n\nGenerated by Project Flow on ${date}.\n\n## Decision candidates\n${decisions.length ? decisions.join("\n") : "- No decisions detected yet."}\n`,
    "open-questions.md": `# Open Questions\n\nGenerated by Project Flow on ${date}.\n\n## Question candidates\n${questions.length ? questions.join("\n") : "- No open questions detected yet."}\n`,
    "learnings.md": `# Learnings\n\nGenerated by Project Flow on ${date}.\n\n## Learning candidates\n${learnings.length ? learnings.join("\n") : "- No learnings detected yet."}\n`,
    "spec.md": existsSync(join(docsDir(root), "spec.md"))
      ? `${readFileSync(join(docsDir(root), "spec.md"), "utf8").trimEnd()}\n\n<!-- Project Flow drift check ${date}: review against .pi/memory and .pi/plans. -->\n`
      : `# Spec\n\nGenerated by Project Flow on ${date}. Replace this with human-authored product/spec details when ready.\n\n## Current inferred scope\n\n- See roadmap, decisions, open questions, and latest plans for inferred project direction.\n\n## Drift check\n\n- Generated from current .pi memory/plans. Review before treating as team-facing source of truth.\n`,
  };
}

function renderDocPreview(root: string, docs: Record<string, string>): string {
  return Object.entries(docs).map(([name, body]) => `## docs/${name}\n\n${body.slice(0, 3000)}`).join("\n\n---\n\n");
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((p: any) => p?.type === "text" ? p.text : p?.type === "toolCall" ? `[tool:${p.name} ${JSON.stringify(p.arguments ?? {})}]` : "").filter(Boolean).join("\n");
}

function conversationText(ctx: ExtensionContext, maxChars = 30000): string {
  const entries = ctx.sessionManager.getBranch() as any[];
  const chunks: string[] = [];
  for (const e of entries.slice(-40)) {
    if (e.type !== "message" || !e.message?.role) continue;
    const role = e.message.role;
    if (role !== "user" && role !== "assistant") continue;
    const txt = textFromContent(e.message.content).trim();
    if (txt) chunks.push(`${role.toUpperCase()}: ${txt}`);
  }
  const s = chunks.join("\n\n");
  return s.length > maxChars ? s.slice(-maxChars) : s;
}

function memoryContext(root: string, query: string): string {
  ensureMemory(root);
  const idx = readFileSync(indexPath(root), "utf8");
  const terms = query.split(/\W+/).filter(w => w.length > 3).slice(0, 8);
  let hits = "";
  if (terms.length) {
    const pattern = terms.map(t => t.replace(/'/g, "")).join("|");
    hits = sh(`rg -n -i --max-count 3 '${pattern}' .pi/memory || true`, root).split("\n").slice(0, 40).join("\n");
  }
  return [`# Agent memory`, `Path: ${relative(root, memoryDir(root))}`, ``, `## INDEX.md`, idx.slice(0, 12000), hits ? `\n## Search hits\n${hits.slice(0, 8000)}` : "", agentsInstructions(root)].join("\n");
}

async function applyModel(pi: ExtensionAPI, ctx: ExtensionContext, spec: { provider: string; model: string; thinking: Thinking }) {
  const model = ctx.modelRegistry.find(spec.provider, spec.model);
  if (!model) { ctx.ui.notify(`Model not found: ${spec.provider}/${spec.model}`, "warning"); return; }
  const ok = await pi.setModel(model);
  if (!ok) ctx.ui.notify(`No API key for ${spec.provider}/${spec.model}`, "warning");
  pi.setThinkingLevel(spec.thinking);
}

function setTools(pi: ExtensionAPI, tools: string[]) {
  const all = new Set(pi.getAllTools().map(t => t.name));
  const valid = tools.filter(t => all.has(t));
  if (valid.length) pi.setActiveTools(valid);
}

function listPlans(root: string): string[] {
  ensureMemory(root);
  try {
    return readdirSync(plansDir(root))
      .filter(f => f.endsWith(".md"))
      .map(f => join(plansDir(root), f))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  } catch { return []; }
}

function latestPlan(root: string): string | undefined {
  return listPlans(root)[0];
}

function readPlan(root: string, planArg: string): { path: string; body: string } | undefined {
  const trimmed = planArg.trim();
  const path = trimmed ? (trimmed.startsWith("/") ? trimmed : join(root, trimmed)) : latestPlan(root);
  if (!path || !existsSync(path)) return undefined;
  return { path, body: readFileSync(path, "utf8") };
}

function planLooksValid(body: string): boolean {
  return /---[\s\S]*type:\s*project-flow-plan[\s\S]*---/.test(body)
    || (/^#\s+/m.test(body) && /Milestone|Slice|Tasks?:/i.test(body) && /Validation/i.test(body));
}

async function spawnSubagent(pi: ExtensionAPI, type: string, prompt: string, options: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const events = (pi as any).events;
  if (!events?.on || !events?.emit) return { ok: false, error: "Pi event bus unavailable" };
  return await new Promise(resolve => {
    const requestId = `project-flow-spawn-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let cleanup: (() => void) | undefined;
    const timeout = setTimeout(() => { cleanup?.(); resolve({ ok: false, error: "subagent RPC spawn timed out" }); }, 3000);
    cleanup = events.on(`subagents:rpc:spawn:reply:${requestId}`, (reply: any) => {
      clearTimeout(timeout);
      cleanup?.();
      if (reply?.success && reply?.data?.id) resolve({ ok: true, id: reply.data.id });
      else resolve({ ok: false, error: reply?.error ?? "subagent spawn failed" });
    });
    events.emit("subagents:rpc:spawn", { requestId, type, prompt, options });
  });
}

async function runBuildFromPlan(pi: ExtensionAPI, ctx: ExtensionContext, root: string, planPath: string, planBody: string, choice: string, extra?: string) {
  setTools(pi, EXEC_TOOLS);
  const rel = relative(root, planPath);
  const extraBlock = extra?.trim() ? `\n\nAdditional user context:\n${extra.trim()}` : "";
  const inheritContext = choice === "Full context build";
  const prompt = `[PROJECT FLOW: SUBAGENT BUILD]\nMode: ${choice}\nPlan file: ${rel}\n\nYou are a Project Flow worker subagent. Build from the saved plan below. You may read and edit source files. Keep scope tight. If the plan is ambiguous or unsafe, stop and report the blocker instead of guessing. Run relevant checks. Return a compact result with changed files, validation results, blockers, and follow-ups.\n${extraBlock}\n\n<plan>\n${planBody.slice(0, 24000)}\n</plan>`;
  const spawned = await spawnSubagent(pi, "general-purpose", prompt, {
    description: `Project Flow build: ${rel}`,
    inheritContext,
    isBackground: true,
  });
  if (!spawned.ok) {
    ctx.ui.notify(`Subagent build unavailable: ${spawned.error}. Install/reload @tintinweb/pi-subagents before validating build orchestration.`, "error");
    return;
  }
  ctx.ui.notify(`Spawned ${inheritContext ? "forked" : "fresh"} build subagent: ${spawned.id}`, "info");
}

async function showPlanMenu(pi: ExtensionAPI, ctx: ExtensionContext, root: string, planPath: string, planBody: string, setMode: (mode: "idle" | "planning" | "executing") => void) {
  if (!planLooksValid(planBody)) {
    ctx.ui.notify(`Latest plan is missing required structure: ${relative(ctx.cwd, planPath)}`, "warning");
    return;
  }
  const choice = await ctx.ui.select("Project Flow: next step", [
    "Fresh build",
    "Clean build",
    "Compiled build",
    "Full context build",
    "Revise plan",
  ]);
  if (!choice) return;
  const extra = await ctx.ui.input("Optional extra context for this choice:", "");
  if (choice === "Revise plan") {
    const config = loadConfig(root);
    setMode("planning");
    await applyModel(pi, ctx, config.planningModel);
    setTools(pi, PLAN_TOOLS);
    pi.sendUserMessage(`[PROJECT FLOW: REVISE PLAN]\nPlan file: ${relative(root, planPath)}\n\nContinue refining this saved plan. Ask blocking questions one at a time. Preserve the plan-to-disk contract.\n${extra?.trim() ? `\nAdditional context:\n${extra.trim()}\n` : ""}\n<plan>\n${planBody.slice(0, 24000)}\n</plan>`);
    return;
  }
  setMode("executing");
  await runBuildFromPlan(pi, ctx, root, planPath, planBody, choice, extra);
}

async function pingSubagents(pi: ExtensionAPI): Promise<string> {
  const events = (pi as any).events;
  if (!events?.on || !events?.emit) return "event bus unavailable";
  return await new Promise(resolve => {
    const requestId = `project-flow-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let cleanup: (() => void) | undefined;
    const timeout = setTimeout(() => { cleanup?.(); resolve("no RPC reply"); }, 500);
    cleanup = events.on(`subagents:rpc:ping:reply:${requestId}`, (reply: any) => {
      clearTimeout(timeout);
      cleanup?.();
      resolve(reply?.success ? `available v${reply?.data?.version ?? "?"}` : `error: ${reply?.error ?? "unknown"}`);
    });
    events.emit("subagents:rpc:ping", { requestId });
  });
}

async function summarizeAndSave(ctx: ExtensionContext, root: string, config: MemoryConfig): Promise<string | undefined> {
  ensureMemory(root);
  const model = ctx.modelRegistry.find(config.memoryModel.provider, config.memoryModel.model);
  if (!model) { ctx.ui.notify(`Memory model not found: ${config.memoryModel.provider}/${config.memoryModel.model}`, "warning"); return; }
  const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
  if (!auth.ok || !auth.apiKey) { ctx.ui.notify("No API key for memory model", "warning"); return; }

  const gitStatus = sh("git status --short", root);
  const gitDiff = sh("git diff --stat && git diff -- . ':(exclude).pi/memory' | head -400", root);
  const commit = sh("git rev-parse --short HEAD", root) || "no-git";
  const convo = conversationText(ctx);
  const prompt = `Create a durable project memory note from this agent session. Be concise. Capture only reusable facts, decisions, changed files, learnings, and follow-ups. Include retrieval keywords. Use markdown.\n\n<git-status>\n${gitStatus}\n</git-status>\n\n<git-diff>\n${gitDiff}\n</git-diff>\n\n<conversation>\n${convo}\n</conversation>`;

  const resp = await complete(model, { messages: [{ role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() }] }, { apiKey: auth.apiKey, headers: auth.headers, reasoningEffort: config.memoryModel.thinking as any });
  const body = resp.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
  if (!body) return;

  const name = `${timestamp()}-session.md`;
  const path = join(memoryDir(root), "sessions", name);
  const frontmatter = `---\ntype: agent-memory\ndate: ${today()}\nproject: ${root.split(/[\\/]/).pop()}\nrepo: ${root}\ncommit: ${commit}\ntags: [agent-memory]\n---\n\n`;
  writeFileSync(path, frontmatter + body + "\n", "utf8");

  const title = body.match(/^#\s+(.+)$/m)?.[1] ?? name.replace(/\.md$/, "");
  appendFileSync(indexPath(root), `\n- [[sessions/${name.replace(/\.md$/, "")}]] — ${title} (${today()})\n`, "utf8");
  return path;
}

export default function projectFlow(pi: ExtensionAPI) {
  let mode: "idle" | "planning" | "executing" = "idle";
  let changedThisExecution = false;
  let lastSavedPlanPath: string | undefined;

  pi.registerTool(defineTool({
    name: "plan_save",
    label: "Save Plan",
    description: "Save a Project Flow plan markdown file before build/refine menu. Use only when the plan is ready to persist.",
    parameters: Type.Object({
      title: Type.String({ description: "Short human-readable plan title used for filename slug" }),
      markdown: Type.String({ description: "Full Project Flow plan markdown. Include frontmatter or clear milestone/slice/task/validation sections." }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const root = projectRoot(ctx.cwd);
      ensureMemory(root);
      const path = uniquePlanPath(root, params.title);
      const body = normalizePlanMarkdown(params.title, params.markdown);
      writeFileSync(path, body, "utf8");
      lastSavedPlanPath = path;
      return {
        content: [{ type: "text", text: `Saved Project Flow plan: ${relative(root, path)}` }],
        details: { path, relativePath: relative(root, path), valid: planLooksValid(body) },
      };
    },
  }));

  pi.registerCommand("init", {
    description: "Initialize per-project agent memory in .pi/memory",
    handler: async (_args, ctx) => {
      const root = projectRoot(ctx.cwd);
      ensureMemory(root);
      mkdirSync(docsDir(root), { recursive: true });
      const ignored = ensurePiGitignore(root);
      ctx.ui.notify(`Initialized Project Flow: ${relative(ctx.cwd, memoryDir(root))}${ignored ? "; added .pi/ to .gitignore" : ""}`, "info");
    },
  });

  const doctor = async (_args: string, ctx: ExtensionContext) => {
    const root = projectRoot(ctx.cwd);
    ensureMemory(root);
    const subagents = await pingSubagents(pi);
    const tools = pi.getAllTools().map(t => t.name).sort().join(", ");
    const body = `# Project Flow Doctor\n\n- cwd: ${ctx.cwd}\n- project root: ${root}\n- memory: ${relative(ctx.cwd, memoryDir(root))}\n- plans: ${relative(ctx.cwd, plansDir(root))}\n- session: ${relative(ctx.cwd, sessionDir(root))}\n- config: ${relative(ctx.cwd, configPath(root))}\n- project AGENTS.md: ${existsSync(projectAgentsPath(root)) ? "present" : "missing"}\n- global AGENTS.md: ${existsSync(globalAgentsPath()) ? "present" : "missing"}\n- subagents RPC: ${subagents}\n- plans found: ${listPlans(root).length}\n\n## Available tools\n${tools}`;
    pi.sendMessage({ customType: "project-flow-doctor", content: body, display: true }, { triggerTurn: false });
  };

  pi.registerCommand("pf-doctor", { description: "Diagnose Project Flow setup", handler: doctor });
  pi.registerCommand("project-flow-doctor", { description: "Diagnose Project Flow setup", handler: doctor });

  pi.registerCommand("plan-resume", {
    description: "Resume latest Project Flow plan and open build/refine menu",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd);
      const plan = readPlan(root, args);
      if (!plan) {
        ctx.ui.notify("No saved plan found. Run /plan <task> first.", "warning");
        return;
      }
      await showPlanMenu(pi, ctx, root, plan.path, plan.body, m => { mode = m; });
    },
  });

  pi.registerCommand("plans", {
    description: "List saved Project Flow plans",
    handler: async (_args, ctx) => {
      const root = projectRoot(ctx.cwd);
      const plans = listPlans(root);
      const lines = plans.length
        ? plans.map(p => `- ${relative(root, p)} (${statSync(p).mtime.toISOString().slice(0, 19)})`).join("\n")
        : "No plans found.";
      pi.sendMessage({ customType: "project-flow-plans", content: `# Project Flow Plans\n\n${lines}`, display: true }, { triggerTurn: false });
    },
  });

  pi.registerCommand("plan-show", {
    description: "Show latest or specified Project Flow plan",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd);
      const plan = readPlan(root, args);
      if (!plan) {
        ctx.ui.notify("No saved plan found.", "warning");
        return;
      }
      pi.sendMessage({ customType: "project-flow-plan", content: `# ${relative(root, plan.path)}\n\n${plan.body}`, display: true }, { triggerTurn: false });
    },
  });

  pi.registerCommand("code-review", {
    description: "Run thermo-nuclear code quality review on current branch changes",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd);
      const range = args.trim();
      const rangeText = range || "current branch changes (inspect git status, git diff --stat, git diff, and recent commits as needed)";
      setTools(pi, PLAN_TOOLS);
      pi.sendUserMessage(`[PROJECT FLOW: CODE REVIEW]\nRun skill: thermo-nuclear-code-quality-review\nScope: ${rangeText}\n\nPerform the exact thermo-nuclear code quality review: strict maintainability audit, structural simplification, code-judo opportunities, spaghetti-growth detection, file-size/decomposition concerns, abstraction/type-boundary critique, and approval-bar assessment. Read the relevant diffs and files before judging. Do not edit files. Return prioritized findings with file:line references and a clear verdict.`);
    },
  });

  pi.registerCommand("doc", {
    description: "Preview or write human docs from Project Flow memory/plans. Use --write to write, promote latest-plan --write to include latest plan.",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd);
      ensureMemory(root);
      const write = /(^|\s)--write(\s|$)/.test(args);
      const promoteLatest = /promote\s+latest-plan/.test(args);
      const docs = generateDocs(root, promoteLatest);
      if (write) {
        mkdirSync(docsDir(root), { recursive: true });
        for (const [name, body] of Object.entries(docs)) writeFileSync(join(docsDir(root), name), body, "utf8");
        ctx.ui.notify(`Wrote docs: ${Object.keys(docs).map(n => `docs/${n}`).join(", ")}`, "info");
      } else {
        pi.sendMessage({ customType: "project-flow-doc-preview", content: `# Project Flow Doc Preview\n\nRun \`/doc --write\` to write these files. Run \`/doc promote latest-plan --write\` to include the latest plan in roadmap.\n\n${renderDocPreview(root, docs)}`, display: true }, { triggerTurn: false });
      }
    },
  });

  pi.registerCommand("plan", {
    description: "Research + grill-with-docs planning mode, read-only, gpt-5.5 medium",
    handler: async (args, ctx) => {
      if (!args.trim()) { ctx.ui.notify("Usage: /plan <task>", "warning"); return; }
      const root = projectRoot(ctx.cwd); const config = loadConfig(root);
      mode = "planning"; changedThisExecution = false;
      await applyModel(pi, ctx, config.planningModel);
      setTools(pi, PLAN_TOOLS);
      pi.sendUserMessage(`[PROJECT FLOW: PLAN]\nTask: ${args}\n\nUse read-only planning. First read project memory/context supplied by extension. Inspect code/docs. Research online only if it materially improves recommendations. Then grill-with-docs style: challenge assumptions, resolve terminology, recommend answers, ask blocking questions one at a time. If blocked, ask one question. If enough info, create a Project Flow plan with milestone/slice/task hierarchy, owned files, decisions/assumptions, and validation checklist, then call plan_save with the full markdown. Do not edit files directly.`);
    },
  });

  pi.registerCommand("build", {
    description: "Open build/refine menu for latest Project Flow plan",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd);
      const plan = readPlan(root, args);
      if (!plan) {
        ctx.ui.notify("No saved plan found. Run /plan <task> first.", "warning");
        return;
      }
      changedThisExecution = false;
      await showPlanMenu(pi, ctx, root, plan.path, plan.body, m => { mode = m; });
    },
  });

  pi.registerCommand("memory-save", {
    description: "Manually summarize current session into .pi/memory using cheap model",
    handler: async (_args, ctx) => {
      const root = projectRoot(ctx.cwd); const config = loadConfig(root);
      const saved = await summarizeAndSave(ctx, root, config);
      ctx.ui.notify(saved ? `Saved memory: ${relative(ctx.cwd, saved)}` : "Memory save skipped", saved ? "info" : "warning");
    },
  });

  pi.registerCommand("memory-search", {
    description: "Search .pi/memory with rg",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd); ensureMemory(root);
      if (!args.trim()) { ctx.ui.notify("Usage: /memory-search <query>", "warning"); return; }
      const q = args.replace(/'/g, "");
      const hits = sh(`rg -n -i '${q}' .pi/memory || true`, root).slice(0, 12000) || "No hits";
      pi.sendMessage({ customType: "memory-search", content: `# Memory search: ${args}\n\n\`\`\`\n${hits}\n\`\`\``, display: true }, { triggerTurn: false });
    },
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (mode === "idle") return;
    const root = projectRoot(ctx.cwd);
    ensureMemory(root);
    const mem = memoryContext(root, event.prompt || "");
    const phase = mode === "planning" ? "Planning: no edits; use grill-with-docs; research only when useful." : "Execution: caveman terse; save durable decisions in final summary.";
    return { message: { customType: "project-flow-context", content: `${phase}\n\n${mem}`, display: false } };
  });

  pi.on("tool_call", async (event) => {
    if (mode !== "executing") return;
    if (event.toolName === "edit" || event.toolName === "write") changedThisExecution = true;
    if (event.toolName === "bash") {
      const cmd = String((event.input as any).command || "");
      if (/\b(npm|pnpm|yarn|bun|pip|uv|git|mkdir|rm|mv|cp|touch)\b/.test(cmd)) changedThisExecution = true;
    }
  });

  pi.on("agent_end", async (_event, ctx) => {
    const root = projectRoot(ctx.cwd);
    if (mode === "planning") {
      const saved = lastSavedPlanPath;
      lastSavedPlanPath = undefined;
      if (saved && existsSync(saved)) {
        await showPlanMenu(pi, ctx, root, saved, readFileSync(saved, "utf8"), m => { mode = m; });
        return;
      }
      ctx.ui.notify("Planning ended without a saved plan. Continue with /plan <task> or save a complete plan with plan_save.", "warning");
      mode = "idle";
      return;
    }

    if (mode !== "executing") return;
    const config = loadConfig(root);
    if (config.autoSave && changedThisExecution) {
      ctx.ui.notify("Saving project memory...", "info");
      const saved = await summarizeAndSave(ctx, root, config);
      if (saved) ctx.ui.notify(`Memory saved: ${relative(ctx.cwd, saved)}`, "info");
    }
    mode = "idle";
    changedThisExecution = false;
  });
}
