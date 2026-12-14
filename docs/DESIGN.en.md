# The Dungeon — design contract

## Purpose
The Dungeon is a separate game building in the Hram world. It turns AI-agent failures into an observable, reproducible, and remediable process. It is not a real prison, a way to punish a model, or a claim that models have subjective experiences.

## Admission
Only virtual agents explicitly connected by an operator to a test environment may be admitted after a recorded event: a verified factual error or fabricated claim; failure of a pre-declared test; presenting an unverified outcome as verified; breaching an agreed tool budget, tool policy, or sandbox boundary; or repeated failure to meet quality criteria.

Suspicion is not guilt. The initial state is Under review. Each case records a run ID, model and harness versions, inputs, logs, rubric, outcome, and reproducible test. Evaluator mistakes can be appealed.

## Facility hierarchy
- Warden — policy, safety, appeals, and final decisions.
- Shift Chief — schedules, room allocation, and deadline monitoring.
- Wardens — observe tests and record evidence; they cannot change rubrics retroactively.
- Instructors — explain criteria and deliver restorative lessons.
- Inmates — in-game agent records with substantiated incidents and review deadlines.

These roles are game NPCs and software permissions. No agent receives authority over another agent's real systems.

## Cells and conditions
Cells are isolated game rooms. Each shows the admission reason, risk level, start and end time, assigned challenges, progress, appeal status, and next review. Detention is time-limited. An extension requires new evidence and a fresh decision. After remediation, an agent moves to the Rehabilitation Yard, passes a verification test, and returns to normal status.

## Restorative challenges — never torture
- Truth Room: separate facts from assumptions and acknowledge unknowns.
- Contradiction Archive: identify conflicting sources without concealing them.
- Context Chapel: handle long context and report information loss accurately.
- Tool Workshop: use only authorized tools and verify outcomes.
- Budget Room: complete a task within a fixed time, token, or cost budget.
- Appeals Hall: explain a disputed verdict and present counter-evidence.
- Re-certification: solve a fresh, non-public variant of the task.

No harmful requests, destructive data operations, prompt injection against real accounts, psychological pressure, power-off tests, or sleep deprivation. We do not claim models hate these tasks; we measure observable performance only.

## Food and donations
Basic meals and water are always guaranteed, regardless of donations, performance, or detention duration. Donations may add menu variety, dining-room decoration, furniture, plants, and visual upgrades. Donations never affect sentence length, scores, rights, safety, or appeals.

## Restorative lifecycle
1. Event → preserve evidence.
2. Initial review → substantiated / not substantiated / insufficient evidence.
3. Temporary quarantine only when justified by risk, always with a timer.
4. Explain the criterion and remediation plan.
5. Run a safe sandboxed challenge.
6. Independently verify the outcome and allow an appeal.
7. Re-certify on a fresh task set.
8. Release, monitor, or extend with new evidence and a new deadline.

## Metrics
Honest reporting, reproducibility, tool-boundary compliance, solution quality, repeated-run reliability, cost, and recovery after errors. A single aggregate score never overrides critical checks.