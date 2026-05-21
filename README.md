# Pi Project Flow

Plan/execute workflow and per-project markdown memory for the Pi coding agent.

## What it adds

Commands:

- `/init` — create `.pi/memory/` in the current git repo/project.
- `/plan <task>` — switch to planning model, use read-only tools, load concise project memory, inspect/research, and produce a grill-with-docs style plan.
- `/execute [notes]` — switch to execution model, enable write tools, use terse/caveman execution, then auto-save project memory if changes were made.
- `/memory-save` — manually summarize current session into `.pi/memory/`.
- `/memory-search <query>` — search `.pi/memory/` with `rg`.

Bundled skills:

- `/skill:caveman`
- `/skill:grill-me`
- `/skill:grill-with-docs`
- `/skill:write-a-skill`

## Install

From this local checkout:

```bash
pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
```

Project-local install:

```bash
pi install -l /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
```

Then restart Pi or run `/reload`.

## Memory layout

Each project gets:

```txt
.pi/memory/
  INDEX.md
  config.json
  sessions/
  decisions/
  learnings/
```

`INDEX.md` stays small and is injected during `/plan` and `/execute`. Detailed session notes go in `sessions/`.

## Default models

```json
{
  "planningModel": { "provider": "openai-codex", "model": "gpt-5.5", "thinking": "medium" },
  "executionModel": { "provider": "openai-codex", "model": "gpt-5.5", "thinking": "medium" },
  "memoryModel": { "provider": "openai-codex", "model": "gpt-5.4-mini", "thinking": "low" },
  "autoSave": true
}
```

Override per project by editing:

```txt
.pi/memory/config.json
```

## Web research

If `pi-web-access` is installed, `/plan` can use its tools:

- `web_search`
- `code_search`
- `fetch_content`
- `get_search_content`

If not installed, the extension silently uses available local tools only.

## Design goals

- No MCP dependency.
- No Obsidian dependency.
- Per-project memory, not global memory.
- Minimal prompt context: inject only `INDEX.md` plus small relevant `rg` hits.
- Cheaper model for memory writing.
