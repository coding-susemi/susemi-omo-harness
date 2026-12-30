---
name: delivery-loop-guard
description: "Stops a research or QA lane from looping on verification instead of delivering. Use when a lane is running a delivery gate, a verify/check script, or repeated correction rounds and the pass criterion is not converging (e.g. verify exit 1 with a large 'major issues' count that barely moves between rounds). Also use when a GPT-class model drives the lane: those models over-verify and will re-run the same check unless a budget is stated up front."
short-description: Budgeted verification that ends in a delivered artifact, not an endless gate
---

# DELIVERY LOOP GUARD

A verification loop is a failure mode, not diligence. The deliverable is an artifact with named gaps, never a gate that keeps failing by a slightly different number.

## When this applies

- A lane has run the same `verify`/`check` command three or more times and the failure count moved by a few percent or less.
- The lane keeps writing "미완료" / "still pending" progress notes while the artifact itself has not changed meaningfully.
- The model driving the lane is GPT-class (`gpt-*`, `*-sol`). Treat the budget below as strict for those models; other models may use it as a default.

## Rules

1. **State the pass criterion once, as one command.** Write down the exact command, its exit-code meaning, and the single number that decides pass/fail. If the criterion is a list of hundreds of "major issues", the criterion is wrong — collapse it to a threshold that a reader can judge.
2. **Budget three correction rounds.** Round = one edit pass plus one verification run. After round three, stop correcting.
3. **Ship with a gap list.** Deliver the artifact as final, with a short, honest list: which items remain unproven, why, and what it would take. An artifact plus gaps beats an unfinished gate.
4. **Never re-run a check to see whether it feels better.** A check runs to answer the written criterion, not to sample outcomes.
5. **Timebox each round.** If a round runs past ~20 minutes of wall clock, close the round and report the state; do not extend it silently.
6. **No re-litigating.** Once a gap is recorded as accepted-for-this-delivery, later rounds do not reopen it. Reopening requires new evidence, named.

## Reporting

When the budget is spent, report in this shape:

- Artifact: absolute path
- Criterion: the one command and threshold
- Result: last run's decisive number
- Gaps: bullet list, each with the reason it stays open
- Next: what would close each gap (or "owner decision")

## Why this exists

Observed on this machine: a research lane spent hours on a delivery gate where `verify` exited 1 with a "major issues" count that moved 502 → 496 between rounds while the artifact was rewritten each time. The cause was not a bad artifact; it was an unbounded correction loop driven by a criterion with no pass state. The harness has no model-specific prompt tuning, so the guard has to live in the instructions a lane loads.
