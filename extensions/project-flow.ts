import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { complete } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type Thinking = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

type MemoryConfig = {
  planningModel: { provider: string; model: string; thinking: Thinking };
  executionModel: { provider: string; model: string; thinking: Thinking };
  memoryModel: { provider: string; model: string; thinking: Thinking };
  autoSave: boolean;
};

const DEFAULT_CONFIG: MemoryConfig = {
  planningModel: { provider: "openai-codex", model: "gpt-5.5", thinking: "medium" },
  executionModel: { provider: "openai-codex", model: "gpt-5.5", thinking: "medium" },
  memoryModel: { provider: "openai-codex", model: "gpt-5.4-mini", thinking: "low" },
  autoSave: true,
};

const PLAN_TOOLS = ["read", "bash", "grep", "find", "ls", "web_search", "code_search", "fetch_content", "get_search_content"];
const EXEC_TOOLS = ["read", "bash", "edit", "write", "web_search", "code_search", "fetch_content", "get_search_content"];

function sh(cmd: string, cwd: string): string {
  try { return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10000 }).trim(); }
  catch { return ""; }
}

function projectRoot(cwd: string): string {
  return sh("git rev-parse --show-toplevel", cwd) || cwd;
}

function memoryDir(root: string): string { return join(root, ".pi", "memory"); }
function indexPath(root: string): string { return join(memoryDir(root), "INDEX.md"); }
function configPath(root: string): string { return join(memoryDir(root), "config.json"); }

function ensureMemory(root: string): void {
  const dir = memoryDir(root);
  mkdirSync(join(dir, "sessions"), { recursive: true });
  mkdirSync(join(dir, "decisions"), { recursive: true });
  mkdirSync(join(dir, "learnings"), { recursive: true });
  if (!existsSync(indexPath(root))) {
    writeFileSync(indexPath(root), `# Agent Memory Index\n\nTiny navigation map for agents. Keep concise. Link to detail notes.\n\n## Current project state\n- No memory captured yet.\n\n## Hot paths\n\n## Decisions\n\n## Learnings\n\n## Recent sessions\n\n`, "utf8");
  }
  if (!existsSync(configPath(root))) {
    writeFileSync(configPath(root), JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n", "utf8");
  }
}

function loadConfig(root: string): MemoryConfig {
  ensureMemory(root);
  try { return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(configPath(root), "utf8")) }; }
  catch { return DEFAULT_CONFIG; }
}

function today(): string { return new Date().toISOString().slice(0, 10); }
function timestamp(): string { return new Date().toISOString().replace(/[:.]/g, "-"); }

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
  return [`# Agent memory`, `Path: ${relative(root, memoryDir(root))}`, ``, `## INDEX.md`, idx.slice(0, 12000), hits ? `\n## Search hits\n${hits.slice(0, 8000)}` : ""].join("\n");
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

  pi.registerCommand("init", {
    description: "Initialize per-project agent memory in .pi/memory",
    handler: async (_args, ctx) => {
      const root = projectRoot(ctx.cwd);
      ensureMemory(root);
      ctx.ui.notify(`Initialized memory: ${relative(ctx.cwd, memoryDir(root))}`, "info");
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
      pi.sendUserMessage(`[PROJECT FLOW: PLAN]\nTask: ${args}\n\nUse read-only planning. First read project memory/context supplied by extension. Inspect code/docs. Research online only if it materially improves recommendations. Then grill-with-docs style: challenge assumptions, resolve terminology, recommend answers, ask blocking questions one at a time. If enough info, produce a numbered Plan. Do not edit files.`);
    },
  });

  pi.registerCommand("execute", {
    description: "Execute approved plan with caveman brevity, then auto-save memory",
    handler: async (args, ctx) => {
      const root = projectRoot(ctx.cwd); const config = loadConfig(root);
      mode = "executing"; changedThisExecution = false;
      await applyModel(pi, ctx, config.executionModel);
      setTools(pi, EXEC_TOOLS);
      const extra = args.trim() ? `\nExecution notes: ${args}` : "";
      pi.sendUserMessage(`[PROJECT FLOW: EXECUTE]\nExecute approved plan. Caveman mode: terse, technical, no fluff. Use full tools. Keep scope tight. Run relevant checks. Mark important decisions in final summary. Extension will save memory after completion.${extra}`);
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
    if (mode !== "executing") return;
    const root = projectRoot(ctx.cwd); const config = loadConfig(root);
    if (config.autoSave && changedThisExecution) {
      ctx.ui.notify("Saving project memory...", "info");
      const saved = await summarizeAndSave(ctx, root, config);
      if (saved) ctx.ui.notify(`Memory saved: ${relative(ctx.cwd, saved)}`, "info");
    }
    mode = "idle";
    changedThisExecution = false;
  });
}
