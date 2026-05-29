# Pi Project Flow Rules and Implementation Status

Date: 2026-05-27

This file is the explicit rule/status ledger for Project Flow. Keep it blunt: implemented, partial, or not implemented.

## Hard rules

1. `/plan` is the primary entry point.
2. Users should not manually save plans. Complete plans are saved through `plan_save`.
3. Build/refine paths require a saved plan.
4. `/build` is a shortcut to the saved-plan menu, not a standalone executor.
5. `/plan-resume` resumes the latest/specified saved plan. Do not use `/resume`; Pi owns it.
6. `.pi/` is agent operational state and is ignored by git.
7. Human/team docs live in root `docs/`.
8. Project `AGENTS.md` overrides global `~/.pi/agent/AGENTS.md`; neither is auto-created.
9. Setup commands use safe presets and should not ask questions.
10. True build execution should be delegated to a fresh/forked subagent when subagents are available.

## Implemented

- `/init`
  - creates `.pi/memory`, `.pi/plans`, `.pi/session`, and `docs/`
  - adds `.pi/` to `.gitignore`
- `/plan`
  - planning mode
  - instructs agent to call `plan_save` when complete
- `plan_save` tool
  - writes `.pi/plans/YYYY-MM-DD-title.md`
  - normalizes missing plan frontmatter
- Post-plan menu
  - Fresh build
  - Clean build
  - Compiled build
  - Full context build
  - Revise plan
- `/plan-resume`
- `/build`
  - opens saved-plan menu only
- `/plans`
- `/plan-show`
- `/doc`
  - preview only by default
- `/doc --write`
  - writes `docs/roadmap.md`, `docs/decisions.md`, `docs/open-questions.md`, `docs/learnings.md`, `docs/spec.md`
- `/doc promote latest-plan --write`
- `/code-review`
  - uses bundled Cursor thermo-nuclear code quality review skill
- `/pf-doctor` / `/project-flow-doctor`
- `/memory-save`
- `/memory-search`
- Fresh/forked subagent build spawn through `@tintinweb/pi-subagents` RPC
  - Fresh/Clean/Compiled build use fresh subagent context
  - Full context build uses inherited/forked context

## Partial / needs hardening

- Plan validation
  - currently lightweight shape validation
  - needs strict parser for milestones/slices/tasks/owned/shared files/status
- Plan status transitions
  - frontmatter exists but status is not robustly updated through `building/done/failed`
- Build orchestration
  - currently spawns one worker subagent for the whole plan
  - not yet slicing plan into per-slice workers
  - no file-ownership conflict scheduler yet
- Subagent result handling
  - subagent is spawned and reports through subagent extension UI/events
  - Project Flow does not yet collect/write structured result files under `.pi/session/build-results/`
- Fresh build
  - true fresh context requires the bundled `vendor/pi-subagents` extension to load successfully
  - no fallback direct parent build by design for validation
- `/doc`
  - uses simple git/rg/file heuristics
  - not yet subagent `doc-curator`
  - drift detection is currently shallow
- `/code-review`
  - read-only prompt-based review
  - not yet delegated to a dedicated fresh reviewer subagent automatically

## Not implemented yet

- `/sync`
- `/init` librarian/subagent exploration
- module memory graph navigation with 3-file cap
- stale/fresh memory tracking via commit/path hashes
- validation Level 1/2/3 execution
- validation command config and package-script detection
- shared-file ownership scheduler
- slice merge/serialization logic
- batch failure fixing
- research subagent triggers
- structured subagent result files
- subagent adapter abstraction supporting multiple backends
- custom TUI with true Tab-to-annotate option context
- automatic companion extension installer

## Bundled subagent backend

`@tintinweb/pi-subagents` is vendored under `vendor/pi-subagents` and loaded from this package manifest. No separate companion package install is required for true fresh/forked build.

If a global `npm:@tintinweb/pi-subagents` install also exists, remove or disable it to avoid duplicate subagent commands:

```bash
pi remove npm:@tintinweb/pi-subagents
```

Then in Pi:

```txt
/reload
/pf-doctor
```

`/pf-doctor` should report subagents RPC as available. If not available, Fresh/Clean/Compiled/Full-context build orchestration is not validation-ready.
