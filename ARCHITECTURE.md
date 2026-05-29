# Pi Project Flow Architecture

Date: 2026-05-27

## Current direction

Project Flow is a plan-first workflow extension for Pi. `/plan` is the main entry point. A build path cannot exist without a saved plan.

The workflow is:

```txt
/plan <task>
  -> planning/grilling
  -> if blocked: ask one question, no plan saved
  -> if complete: call plan_save automatically
  -> save .pi/plans/YYYY-MM-DD-title.md
  -> show build/refine menu
```

Manual plan saving is not part of the user workflow. The model calls the `plan_save` tool when a usable plan exists.

## Commands

Implemented:

- `/init` — create additive Project Flow `.pi/` structure, create `docs/`, and add `.pi/` to `.gitignore`.
- `/plan <task>` — planning mode. Produces and saves a plan via `plan_save` when complete.
- `/plan-resume [plan-file]` — open the latest/specified saved plan and show the build/refine menu.
- `/build [plan-file]` — safe shortcut to the saved-plan menu. It refuses to run without a plan.
- `/plans` — list saved plans.
- `/plan-show [plan-file]` — show latest/specified plan.
- `/doc` — preview human docs from `.pi` memory/plans.
- `/doc --write` — write tracked docs files.
- `/doc promote latest-plan --write` — include latest plan in roadmap.
- `/code-review [git-range]` — run Cursor's thermo-nuclear code quality review skill in read-only review mode.
- `/pf-doctor` / `/project-flow-doctor` — diagnose paths, tools, AGENTS.md, and subagent RPC.
- `/memory-save` — summarize current session to memory.
- `/memory-search <query>` — search memory with `rg`.

Planned:

- `/sync` — refresh stale module memory.
- subagent-backed true fresh build.
- validation levels.

## Post-plan menu

After `plan_save`, Project Flow opens an interactive menu:

- Fresh build — present as a future/subagent-backed option; current implementation cannot truly clear context.
- Clean build — build with cleanup emphasis.
- Compiled build — build with compact decision context.
- Full context build — build with current context.
- Revise plan — return to planning/refinement.

Current UX uses arrow-key selection plus optional text input for extra context. True Tab-to-annotate custom TUI is deferred.

## Plan files

Plans live in:

```txt
.pi/plans/YYYY-MM-DD-title.md
```

Plans are human-readable markdown with a minimum machine-readable contract. If frontmatter is missing, `plan_save` normalizes the plan with:

```yaml
---
type: project-flow-plan
version: 1
status: draft
created: YYYY-MM-DD
title: ...
---
```

A build/refine path validates that the plan has usable structure. Current validation is lightweight; hard contract parsing/status updates are next.

## Memory layout

```txt
.pi/
  memory/
    INDEX.md
    config.json
    modules/
    errors/
    sessions/
    decisions/   # legacy-compatible
    learnings/   # legacy-compatible
  plans/
  session/
```

Memory is per-project. `.pi/memory/decisions` and `.pi/memory/learnings` remain for compatibility with older installs.

## AGENTS.md policy

Instructions are lazy-loaded only when context is assembled.

Precedence:

1. project `AGENTS.md`
2. global `~/.pi/agent/AGENTS.md`
3. none

Project instructions override global instructions. Project Flow does not auto-create either file.

## Subagent strategy

First supported backend target: vendored `tintinweb/pi-subagents`, because it exposes cross-extension RPC (`subagents:rpc:ping`, `subagents:rpc:spawn`, `subagents:rpc:stop`). The source is bundled under `vendor/pi-subagents` so Project Flow does not depend on a separately installed, drifting companion package.

Current implementation uses that RPC for build execution:

- Fresh/Clean/Compiled build spawn a fresh background `general-purpose` worker subagent with `inheritContext: false`.
- Full context build spawns a forked/inherited-context worker subagent with `inheritContext: true`.
- If subagent RPC is unavailable, Project Flow reports an error and does not silently fall back to parent-agent execution.

`nicobailon/pi-subagents` remains useful as workflow inspiration for scout/planner/worker/reviewer/oracle patterns.

Project Flow should still grow an internal adapter so the core workflow is not locked to one backend.

## Context strategy

- Keep tools mode-scoped.
- Inject memory just-in-time.
- Do not inject AGENTS.md constantly.
- Avoid full transcript returns from future subagents; prefer result files.
- Context/compaction extensions are optional companion tools, not hard dependencies yet.

## Code review

Project Flow bundles Cursor's `thermo-nuclear-code-quality-review` skill from:

<https://github.com/cursor/plugins/blob/main/cursor-team-kit/skills/thermo-nuclear-code-quality-review/SKILL.md>

`/code-review [git-range]` invokes that skill as a strict read-only maintainability audit. It should inspect diffs/files, flag structural regressions, code-judo opportunities, spaghetti growth, file-size/decomposition issues, abstraction/type-boundary problems, and return a clear verdict. It must not edit files.

## Human docs and git policy

`.pi/` is agent operational state and is ignored by git. `/init` automatically adds:

```gitignore
.pi/
```

Human/team docs live in tracked root `docs/` files:

```txt
docs/roadmap.md
docs/decisions.md
docs/open-questions.md
docs/learnings.md
docs/spec.md
```

`/doc` previews by default. `/doc --write` writes docs. `/doc promote latest-plan --write` includes the latest plan in the roadmap.

`docs/spec.md` is generated as a stub if missing. If it exists, `/doc` checks for drift by adding a review marker; richer drift detection is planned.

## Next implementation priorities

1. Harden plan parsing and status updates.
2. Improve `/doc` drift detection and doc generation quality.
3. Add validation command config.
4. Add `/sync` and module memory navigation.
5. Add subagent adapter spike for true fresh build and delegated execution.
