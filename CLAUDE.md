# CLAUDE.md

@AGENTS.md

## Claude-specific project workflow

This repository is the source of truth. Do not rely on chat history or model-specific memory to reconstruct project state.

### At the start of every session
1. Read `AGENTS.md`, `PROJECT_MEMORY.md`, and `HANDOFF.md`.
2. Inspect the actual repository, git status, recent commits, and relevant source files.
3. Treat source code and tests as authoritative for what is implemented. Treat `HANDOFF.md` as a navigation aid, not proof that code works.
4. Identify the current phase and the next concrete task. Do not restart completed work or rewrite working code without a reason.
5. If the handoff conflicts with the code, investigate and correct the handoff.

### During development
- Follow the product roadmap and priorities in `PROJECT_MEMORY.md` and `AGENTS.md`.
- Keep changes focused and preserve existing behavior.
- Record meaningful product/architecture decisions in `PROJECT_MEMORY.md` under the Decision Log.
- Do not claim a feature, test, build, or deployment is complete unless verified.
- Do not silently add paid services, remote APIs, cloud storage, accounts, or photo uploads.
- Ask before making a major product-direction change or introducing a dependency with significant tradeoffs.

### At the end of every task/session — mandatory
Update `HANDOFF.md` so another coding agent can continue without this conversation. Include:
- Date and agent/tool used.
- Current phase and objective.
- What was changed, including important file paths.
- What is actually working.
- Commands run and exact results for build, lint, typecheck, and tests (or say “not run”).
- Known bugs, blockers, and unverified assumptions.
- The single best next task, with enough detail to begin.
- Any decisions that should be promoted to `PROJECT_MEMORY.md`.

Keep `HANDOFF.md` concise and current. Replace stale “next steps”; do not merely append endless status updates.

### Handoff between Claude and Cursor
When asked to hand off:
1. Finish or safely pause the current task.
2. Update `HANDOFF.md` and `PROJECT_MEMORY.md`.
3. Ensure all changes are saved to the project files.
4. Provide a short handoff summary and the exact next task.
5. Never assume the next agent can see this conversation.

When starting after another agent, read the handoff and independently inspect the repository before continuing.
