# Proposed Project Flow Plan — Evaluation Notes

Date: 2026-05-27

## Summary

The proposed upgrade is directionally strong: it moves Project Flow from simple `/plan` + `/build` mode switching into a durable planning, memory-navigation, and delegated build workflow.

The main unresolved design choice is how much is enforced by extension code versus by prompts/subagent behavior. The safest framing is:

> The plan file is flexible human markdown, but contains a small required machine-readable contract that the build/refine path validates before executing.

That preserves flexible planning while making build dependable.

## Recommended plan contract

Use readable markdown with required structure or frontmatter fields. The build/refine path should reject plans that cannot provide:

- plan id/title
- status: draft/approved/building/done/failed
- milestones/slices/tasks
- explicit owned files per slice or task
- validation checklist
- assumptions/decisions block

Suggested minimum:

```markdown
---
type: project-flow-plan
version: 1
status: approved
---

# Plan: Auth Login

## Milestone: Auth

### Slice: User can log in

Owned files:
- src/auth/types.ts
- src/auth/jwt.ts
- src/routes/auth.ts

Tasks:
- [ ] create AuthConfig type -> src/auth/types.ts
- [ ] implement signToken() -> src/auth/jwt.ts
- [ ] add login route -> src/routes/auth.ts

## Validation
- [ ] compiles without errors
- [ ] signToken returns valid JWT
```

`/build` can be flexible about prose, but strict about these blocks existing.

## Ambiguous gaps to resolve

### 1. Subagent integration API

The proposed design depends heavily on fork/fresh subagents. This should be verified before building orchestration.

Findings:

- `tintinweb/pi-subagents` exposes cross-extension RPC over `pi.events` with `subagents:rpc:ping`, `subagents:rpc:spawn`, and `subagents:rpc:stop`.
- `nicobailon/pi-subagents` has richer planner/worker/reviewer/oracle/scout workflows, fork/fresh context, artifacts, async runs, chains, and result files, but its public integration surface appears more slash/tool-oriented.

Recommendation:

- Use `tintinweb/pi-subagents` first if Project Flow needs programmatic spawning from this extension.
- Evaluate `nicobailon/pi-subagents` for agent prompts, roles, chain patterns, fork filtering, artifacts, and planner/worker/oracle loop design.

### 2. Orchestrator source access

Current principle says the orchestrator never reads source files directly. This may be too strict.

Recommended wording:

> The orchestrator never writes code and does not perform implementation-level source exploration unless resolving orchestration failure. Normal source inspection is delegated to subagents.

### 3. File ownership model

Need special cases for:

- shared config files
- package manifests
- test files
- generated files
- barrel exports/index files
- migrations
- files touched by validation fixes

Recommendation:

- Ownership should be per slice.
- Tasks inherit slice ownership.
- Shared files must be declared in `Shared files:` and serialized by the orchestrator.

### 4. Memory freshness

Define staleness mechanically. Options:

- frontmatter `last_verified_commit`
- list of `tracked_paths`
- content hash per tracked path
- manual `stale: true`

Recommended frontmatter:

```yaml
last_verified_commit: abc1234
tracked_paths:
  - src/auth/**
stale: false
```

### 5. Memory write status

Passive decisions during `/plan` must not look final too early.

Recommended statuses:

- proposed
- accepted
- rejected
- superseded

Strikethrough remains useful for superseded decisions, but machine status should exist too.

### 6. Validation commands

Validation must be project-configurable. Put command discovery in `AGENTS.md` or `.pi/memory/config.json`.

Example:

```json
{
  "validation": {
    "level1": ["npm run typecheck", "npm test -- --runInBand"],
    "level2": ["npm run test:behavioral"]
  }
}
```

## Extensions/repos to evaluate

### Required / primary

#### `tintinweb/pi-subagents`

Use for:

- programmatic subagent spawning
- background agents
- live token widget
- custom agent types via `.pi/agents/*.md`
- forked context
- worktree isolation
- event bus lifecycle hooks
- cross-extension RPC

Relevant detail: it exposes RPC handlers for other extensions, including spawn/stop. This is likely the best foundation for `/init`, `/build`, and research subagents.

Install candidate:

```txt
npm:@tintinweb/pi-subagents
```

#### `nicobailon/pi-subagents`

Use for evaluation/design borrowing:

- planner/worker/oracle loop
- scout/researcher/reviewer roles
- fork vs fresh context semantics
- result artifacts
- async tracking
- chain workflows
- context filtering/preamble ideas

Potential issue: may not have as simple a public programmatic RPC as tintinweb. Evaluate whether it can be called cleanly from another extension or should remain an optional workflow/prompt dependency.

Install candidate:

```txt
npm:pi-subagents
```

Do not install both globally without testing command/tool name conflicts.

### Context budget / compaction candidates

#### `championswimmer/pi-context-prune`

Use for:

- summarizing completed tool-call batches
- pruning raw tool outputs from future context
- retaining original outputs retrievable via query
- studying context-summary architecture

This is highly relevant to Project Flow's goal of subagents returning structured result files instead of transcripts.

Install candidate:

```txt
npm:pi-context-prune
```

Also evaluate related:

- `championswimmer/pi-context-usage` — visibility into context size breakdown
- `championswimmer/pi-cache-graph` — observe prefix-cache effects of pruning/compaction

#### `victor-software-house/pi-context-optimizer`

Use for:

- bash/read/grep output compaction
- command rewriting
- reducing noisy tool output

Potentially useful if Project Flow's `/build` creates huge validation logs.

#### `alpertarhan/pi-smart-compact`

Use for:

- verification-oriented compaction
- preserving evidence needed for later checks

Relevant for post-plan menu option `[3] Compiled build` and long build sessions.

#### `PSU3D0/pi-dcp`

Use for:

- aggressive dynamic context pruning
- comparison against lighter pruning approaches

Probably not first choice until Project Flow hits real context pressure.

### Optional adjacent extensions to evaluate

#### `ttttmr/pi-context`

Use for:

- explicit context checkpoints/tags
- possible pairing with context-prune `on-context-tag` mode

Could map naturally to milestones/slices.

#### Pi custom compaction example

Pi's own docs/examples include custom compaction patterns. Evaluate before depending on a third-party compaction extension if the needed behavior is small.

Path in local Pi install:

```txt
/home/dom/.npm-global/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/custom-compaction.ts
```

## Recommended implementation order adjustment

### Phase 0 — Spike dependencies before foundation

Before Phase 1, add a short spike:

- install/evaluate one subagent extension at a time
- confirm Project Flow can spawn a child from extension code
- confirm fresh vs fork behavior
- confirm result can be written to a known file
- confirm tool restrictions/model overrides work
- confirm no command/tool conflicts

Acceptance criteria:

- `/pf-spawn-test fresh scout` writes `.pi/session/spawn-test-result.md`
- `/pf-spawn-test fork worker` receives a tiny decision block but not full noisy parent context
- parent extension can detect completion/failure

### Revised Phase 1

- AGENTS.md in project root
- new memory structure with frontmatter
- plan-to-disk with required contract
- post-plan menu shell
- subagent integration spike promoted to real adapter

## Key recommendation

Build a thin internal adapter around subagents:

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
  wait(id: string): Promise<{ status: "ok" | "failed"; resultFile?: string; summary?: string }>;
}
```

Then Project Flow is not locked to one subagent repo.
