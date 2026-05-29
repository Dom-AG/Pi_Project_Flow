# Pi Project Flow Upgrade Plan

Date: 2026-05-27

## Goal

Upgrade `pi-project-flow` from a simple `/plan` + `/build` memory helper into a staged Project Flow workflow with durable plans, module memory, build orchestration hooks, and global Pi installation for testing.

This plan intentionally builds in thin vertical slices so each phase can be tested inside Pi before adding more automation.

## Non-goals for first implementation

- Full autonomous multi-agent build orchestration on day one.
- Perfect Obsidian graph behavior.
- Full `/init` librarian fanout before the plan/build loop works.
- Supporting multiple subagent backends simultaneously without an adapter spike.

## Design principle

The plan file remains human-friendly markdown, but execution depends on a minimum parseable contract. Flexible prose is allowed; missing required sections blocks build.

Command UX decision update:

- `/plan <task>` is the main entry point.
- When planning completes, Project Flow should show an interactive post-plan menu rather than requiring the user to manually type `/build`.
- The menu should support arrow-key selection.
- Tab/annotation behavior is v2/nice-to-have. First implementation uses arrow-key select followed by optional text input.
- `/build` should not be a standalone direct executor without a plan. If kept, it should resolve the latest valid plan and open the same build/refine menu.
- Do not register `/resume`; Pi already owns it for session resume. Use `/plan-resume` for Project Flow continuation.

Required plan fields/sections:

- frontmatter: `type`, `version`, `status`
- title
- milestone/slice/task hierarchy
- owned files per slice or task
- validation checklist
- assumptions/decisions block when relevant

## Phase 0 — Dependency and Pi install spike

Purpose: prove Project Flow can be installed globally, reloaded, and tested in a real Pi session before larger refactors.

### Tasks

1. Add/confirm package metadata supports global `pi install`.
2. Add a simple diagnostic command:
   - `/project-flow-doctor` or `/pf-doctor`
   - reports current project root, memory path, config path, installed mode, available tools, and whether subagent RPC is detectable.
3. Add install/test notes to README:
   ```bash
   pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
   /reload
   /pf-doctor
   ```
4. Install globally into Pi for testing:
   ```bash
   pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
   ```
5. Restart Pi or run:
   ```txt
   /reload
   ```
6. Smoke-test commands:
   - `/init`
   - `/plan test task`
   - `/memory-search test`
   - `/pf-doctor`

### Acceptance criteria

- Package appears in `pi list`.
- Extension loads after `/reload`.
- `/pf-doctor` confirms project root and `.pi/memory` paths.
- Existing `/init`, `/plan`, `/build`, `/memory-save`, `/memory-search` still work.

## Phase 1 — Repository structure and memory migration foundation

Purpose: introduce new directories without breaking old memory.

### Tasks

1. Update memory creation from current layout:
   ```txt
   .pi/memory/
     INDEX.md
     sessions/
     decisions/
     learnings/
   ```

   to additive new layout:
   ```txt
   .pi/memory/
     INDEX.md
     config.json
     modules/
     errors/
     sessions/
   .pi/plans/
   .pi/session/
   ```

2. Keep old `decisions/` and `learnings/` readable if they exist.
3. Add memory frontmatter helpers:
   - parse frontmatter
   - write frontmatter
   - validate feature file shape
4. Add plan directory helper:
   - slug task names
   - create `.pi/plans/YYYY-MM-DD-task-name.md`
   - avoid overwriting by suffixing `-2`, `-3`, etc.
5. Update README memory layout.

### Acceptance criteria

- `/init` creates new structure.
- Existing projects with old memory are not destroyed.
- README matches actual structure.

## Phase 2 — Plan-to-disk contract and post-plan menu

Purpose: make `/plan` produce a durable plan file and immediately offer next actions.

### Tasks

1. Add plan template generator.
2. Add plan parser/validator for required contract.
3. Add a `plan_save` tool so planning can remain read-only while the extension writes the plan file safely.
4. Change `/plan <task>` prompt so final output must either:
   - ask a blocking question, or
   - call/save plan markdown matching template.
5. After planning agent completes with a valid saved plan, show post-plan menu:
   - Fresh build — proceed using saved plan + memory, minimal prior context.
   - Clean build — first remove structural redundancy mechanically, then proceed.
   - Compiled build — summarize decisions to compact build context, then proceed.
   - Full context — keep current context, swap to build tools.
   - Revise plan — continue planning/refinement.
6. Implement menu with arrow-key selection via `ctx.ui.select` or custom TUI.
7. Implement additional context as select followed by optional input prompt. True Tab-to-annotate custom TUI is future polish.
8. Add status transitions:
   - `draft`
   - `approved`
   - `building`
   - `done`
   - `failed`
9. Add `/plans` command to list recent plans.
10. Add `/plan-show [plan]` command to inject/show selected plan.

### Acceptance criteria

- A plan file is always written before any build path.
- Invalid/missing required sections are detected.
- Planning completion opens next-action menu.
- User can refine instead of build.
- `/plans` can locate the latest plan.

## Phase 3 — Build MVP without subagents

Purpose: prove execution can depend on the saved plan before adding subagent complexity.

### Tasks

1. Implement build as a menu action first, not as the primary command.
2. If `/build` remains registered, make it a plan-menu shortcut:
   - resolve latest valid plan
   - validate contract
   - open build/refine menu
   - never execute if no valid plan exists
3. Add `/plan-resume` as the continuation command:
   - if a saved plan exists, recap/open the build-refine menu
   - if no plan exists, notify user to run `/plan <task>`
   - never use `/resume`, because Pi owns it for session resume.
4. Build path injects a build prompt using:
   - selected plan
   - relevant memory index/module summaries if present
   - AGENTS.md/spec.md references if present
5. For MVP, parent agent executes directly with write tools.
6. Track plan status by editing frontmatter or appending a build log section.
7. Run configured validation commands if present.

### Acceptance criteria

- Build path refuses invalid/missing plans.
- Build can execute a small repo change from a plan.
- Plan status/build log is updated.
- No plan means notify user and offer to start `/plan`, not build.

## Phase 4 — Post-plan menu and mode-scoped tools

Purpose: implement the UX decision point after planning.

### Tasks

1. After plan is saved, show menu:
   - Fresh build
   - Clean build
   - Compiled build
   - Full context
   - Revise plan
2. Implement tool swaps for each choice.
3. For options not fully implemented, make behavior explicit and safe:
   - Fresh build: clear/noisy context not possible yet? state limitation and inject only plan + memory.
   - Clean build: prompt for structural cleanup pass.
   - Compiled build: generate decisions block.
   - Full context: swap tools only.
   - Revise plan: return to planning mode.

### Acceptance criteria

- User gets menu after `/plan` success.
- Selected path is visible in conversation.
- No hidden destructive behavior.

## Phase 5 — Subagent adapter spike

Purpose: determine and isolate the subagent backend.

### Candidate backends

1. `tintinweb/pi-subagents`
   - likely best for programmatic extension RPC.
   - evaluate `subagents:rpc:ping`, `subagents:rpc:spawn`, `subagents:rpc:stop`.

2. `nicobailon/pi-subagents`
   - likely best for workflow design and builtin roles.
   - evaluate whether another extension can spawn/wait cleanly.

### Tasks

1. Add internal adapter interface:
   ```ts
   interface SubagentAdapter {
     available(): Promise<boolean>;
     spawn(input: {
       role: string;
       prompt: string;
       context: "fresh" | "fork";
       model?: string;
       tools?: string[];
       outputFile?: string;
     }): Promise<{ id: string }>;
     wait(id: string): Promise<{
       status: "ok" | "failed";
       resultFile?: string;
       summary?: string;
     }>;
   }
   ```
2. Add `/pf-subagent-test` command.
3. Test fresh spawn.
4. Test fork spawn.
5. Test result-file behavior.
6. Test failure behavior.
7. Document installation and conflict notes.

### Acceptance criteria

- Project Flow can detect subagent backend availability.
- Project Flow can spawn at least one child agent programmatically.
- Project Flow can receive completion/failure.
- If unavailable, `/build` falls back to parent-agent MVP mode.

## Phase 6 — `/build` orchestrator with subagents

Purpose: move implementation work out of the orchestrator.

### Tasks

1. Parse plan into slices.
2. Detect file ownership conflicts.
3. Merge or serialize slices touching same owned/shared files.
4. Spawn one worker per slice when safe.
5. Write subagent result files to:
   ```txt
   .pi/session/build-results/<plan-id>/<slice-id>.md
   ```
6. Orchestrator reads result files, not full transcripts.
7. Update plan build log after each slice.
8. Run batch validation after all slices.

### Acceptance criteria

- Orchestrator does not edit code directly in subagent mode.
- Each slice has a result file.
- Build log records success/failure per slice.
- Failed slices surface actionable summary.

## Phase 7 — Feature memory files and navigation

Purpose: replace generic memory with module/feature memory.

### Tasks

1. Add feature file template with frontmatter:
   ```yaml
   summary:
   parent:
   children:
   depends-on:
   required-by:
   tracked_paths:
   last_verified_commit:
   stale: false
   ```
2. Add `link_read`-style helper or internal memory navigator.
3. Add relevance pass:
   - read frontmatter summaries
   - select relevant files
   - read full content only if needed
4. Enforce navigation cap in prompts/tools:
   - max 3 files per navigation pass
5. Write memory updates after build.

### Acceptance criteria

- `/plan` injects scoped memory, not entire memory tree.
- Missing/stale memory is visible.
- New learnings are written to relevant feature file.

## Phase 8 — `/init` and `/sync`

Purpose: add codebase exploration and drift refresh.

### Tasks

1. `/init` reads AGENTS.md/spec.md if present.
2. Detect likely modules from repo structure.
3. For undocumented modules, spawn scout/librarian or use parent fallback.
4. Write module overview files.
5. Synthesize `.pi/session/revamp-roadmap.md`.
6. Add `/sync <module-or-path>`.
7. `/sync` marks affected memory stale/fresh.

### Acceptance criteria

- Existing codebase gets initial module memory.
- `/sync auth` refreshes only auth-related files.
- Roadmap file is generated for large revamps.

## Phase 9 — Validation levels and research subagent

Purpose: automate failure loops carefully.

### Tasks

1. Add validation config to `.pi/memory/config.json`:
   ```json
   {
     "validation": {
       "level1": [],
       "level2": []
     }
   }
   ```
2. Auto-detect common package commands as suggestions only.
3. Run Level 1 after build.
4. Run Level 2 after Level 1 passes or as configured.
5. Add errors memory:
   ```txt
   .pi/memory/errors/*.md
   ```
6. Research subagent triggers only when:
   - error is not in errors memory
   - assumption blocks planning
   - user-defined validation fails and local context is insufficient

### Acceptance criteria

- Validation failures are batched.
- Known errors link to reusable memory.
- Research writes concise findings, not transcripts.

## Phase 10 — Context budget and compaction evaluation

Purpose: keep Project Flow lean.

### Extensions to evaluate

- `championswimmer/pi-context-prune`
- `championswimmer/pi-context-usage`
- `championswimmer/pi-cache-graph`
- `victor-software-house/pi-context-optimizer`
- `alpertarhan/pi-smart-compact`
- `PSU3D0/pi-dcp`
- `ttttmr/pi-context`

### Tasks

1. Install/evaluate one extension at a time.
2. Measure context before/after using context usage tools if available.
3. Decide whether Project Flow should depend on any of them or just document compatibility.
4. Avoid hard dependency unless measurable benefit is clear.

### Acceptance criteria

- Context strategy is documented.
- No unnecessary hard dependency.
- Recommended companion extensions listed in README.

## Global install/test workflow

Use this after each phase:

```bash
# from repo root
pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
```

Then in Pi:

```txt
/reload
/pf-doctor
```

If needed:

```bash
pi list
pi remove pi-project-flow
pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow
```

Suggested test project flow:

```txt
/init
/plan add a tiny README note
/build
/memory-search README
```

## Documentation status

Updated:

- `README.md` — current commands, automatic `plan_save`, memory layout, plan files, build/refine menu, AGENTS.md policy.
- `ARCHITECTURE.md` — current architecture decisions, implemented/planned commands, subagent strategy, context strategy, git policy, next priorities.
- `UPGRADE_PLAN.md` — phased implementation plan and status.
- `PLAN_EVALUATION.md` — original evaluation and dependency research notes.

## Resolved decisions

1. `/plan` is the main entry point.
2. Plans are saved automatically through the `plan_save` tool when complete; users should not manually save plans.
3. `/build` is retained as a safe shortcut to the saved-plan menu, not a standalone executor.
4. `/plan-resume` is the continuation command; `/resume` is avoided because Pi owns it.
5. True Fresh build is future/subagent-backed nice-to-have.
6. First menu UX is arrow-key select plus optional text input; true Tab-to-annotate custom TUI is deferred.
7. Project `AGENTS.md` overrides global `~/.pi/agent/AGENTS.md`; neither is auto-created.
8. First subagent backend target is vendored `tintinweb/pi-subagents`.
9. Build path now delegates to a subagent spawned from a saved plan; finer slice orchestration comes later.
10. `/init` auto-adds `.pi/` to `.gitignore`.
11. Human/team docs live in root `docs/`, not under `.pi` and not under a project-flow subfolder.
12. `/doc` outputs roadmap, decisions, open questions, learnings, and spec.
13. `docs/spec.md` is generated if missing and checked for drift if present.
14. Important plans can be promoted with `/doc promote latest-plan --write`.
15. Setup commands should use safe presets and avoid asking questions.
16. `/init` should be literal/function-only for MVP, no agents.

## Remaining ambiguities

1. Should companion extensions be auto-installed, or only detected/suggested? Current recommendation: avoid hard companion installs; vendor required runtime extensions inside this package.
2. Preferred validation source of truth is currently recommended as: plan checklist, then `.pi/memory/config.json`, then package scripts, then AGENTS.md. Needs implementation.
3. `/init` is local/function-only for MVP. Future librarian/subagent exploration should be explicit opt-in.
4. Shared file ownership rule accepted conceptually; implementation still needed.

## Implementation status

Completed initial Phase 0/1/2 foundation:

- `/pf-doctor`
- `/plan-resume`
- `/plans`
- `/plan-show`
- `/code-review`
- `PI_FLOW_RULES.md` status ledger
- safe `/build` shortcut to plan menu
- additive memory directories
- `.pi/plans` helpers
- `plan_save` tool
- automatic post-plan menu after `plan_save`
- bundled Cursor `thermo-nuclear-code-quality-review` skill
- vendored `@tintinweb/pi-subagents` backend under `vendor/pi-subagents`
- fresh/forked build spawn via bundled subagents RPC
- global install with `pi install /mnt/aslon/05_Testing/Dom/Pi_Project_Flow`

Next implementation step: harden plan contract parsing/status updates, then add validation command config.
