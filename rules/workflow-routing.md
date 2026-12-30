---
alwaysApply: true
---
# Autonomous Workflow & Orchestration Routing

Choose the lightest execution strategy that genuinely fits the task's scale and dependency structure, even when the user does not name a specific skill or mode:

1. **Single / small focused change** (1-2 files, tight local fix, quick lookup):
   - Execute directly without spawning a DAG, plan ceremony, or extra workers.
2. **Independent parallel work** (2-4 unrelated read-only lookups or disjoint file edits with no ordering between them):
   - Use plain parallel `task` background spawns (disjoint write scopes).
3. **Dependency-ordered multi-stage work or large fan-out** (task C requires A and B first; multi-module refactors/builds with staged verification; broad audits, multi-source research, or map-reduce sweeps):
   - Proactively load the `mass-ulw` skill and compose a phase-sized DAG via `tool.workflow` inside `eval` (follow `mass-ulw/references/planning.md`; keep write scopes disjoint and graph size proportional to the ask).
   - Do NOT wait for the user to type "mass-ulw" or "DAG" when genuine stage dependencies or fan-out make a workflow graph materially cleaner and more reliable than ad-hoc serial/parallel spawns.
4. **Structured planning before implementation (`ulw-plan` vs `hyperplan` — judge by task weight, never default blindly to `ulw-plan`)**:
   - **Moderate / bounded multi-step features (`ulw-plan`)**: Clear single-direction architecture, 1-2 repos/domains, straightforward trade-offs, low blast radius → `ulw-plan` (single-lead Prometheus + `plan-reviewer`) → `ulw-execute`.
   - **Heavy / high-risk / architecture-critical work (`hyperplan`)**: High blast radius, self-modifying or core harness/system loops, cross-cutting multi-subsystem contracts, competing design approaches, or high cost of getting the design wrong (runaway, regression, security/data loss, dead automation) → `hyperplan` (Prometheus + adversarial multi-agent critique) → `ulw-execute`.
   - Do **not** assume every plan-worthy request is `ulw-plan` by default; weigh scope, risk, and design ambiguity first and pick `hyperplan` or `ulw-plan` accordingly.

Guardrail: Never force `mass-ulw` on trivial or single-step work where direct execution is faster and cheaper, and never force `hyperplan` on lightweight bounded work where `ulw-plan` suffices.
