# unfold

unfold writes to a unit's chart in Linear at two moments. When the direction changes, it records the decision. When open questions pile up, it groups them into axes and names what each axis absorbed. It asks the user what they settled instead of guessing. It reads the unit's chart before the first write.

A unit is one promise, and one promise is one Linear project, unless the host's rule gives it another shape. The chart is the project's description and its decision comments. A chart that still sits on an issue — an old root issue or a unit's project-less issue — is read and written there until a one-time migration moves it to the project description.

unfold writes only structure and decisions, never status, with three exceptions. It sets a backfilled issue's first state. It closes an issue no PR completes once its every criterion is verified. It makes the state writes the host's promise-unit rule grants a session. The rule decides which, when and by which session; unfold carries the writes for closing and reopening the project (with a 종료 line and the reopen record the host names) and the dated status update (Pulse).

## Lean model

`lean/PromiseUnit/Model.lean` is a Lean 4 model of the promise-unit rule for managing work in Linear: one promise is one Linear project. The model describes the rule; the skill carries the writes the rule calls for. The model has three state machines: the promise project, the pair of an implementation issue and its post-merge verification, and the signal routes that reach choi (push, morning brief, silent); the morning brief's push forward is a judgment the model takes as an input and does not compute. `lean/transitions.md` is the transition table the model reads; the model's docstrings cite its rows.

The main theorems, each stated against the table's rows:

- `closed_invariant`, `reopen_only_by_attach` — when a project closes and reopens (P1–P5); the definition `terminal` says whether a close is Completed or Canceled (P4), and the runs `happy_path_closes_completed` and `cancelled_refused_project_closes_canceled` pin each.
- `act_closed_traces_to_answer`, `duplicate_keeps_go_ahead_filed`, `prod_merge_needs_choi_go_ahead`, `prod_deploy_needs_choi_go_ahead`, `undone_latest_go_ahead_blocks`, `no_go_ahead_needs_no_effect` — the go-ahead gate and the answers sessions record (P7, P8, P10), where a contract admits a step with no go-ahead filed (`contract_admits_unfiled_prod_merge`); `deploy_after_impl_closed` — a deploy follows its implementation's merge (P8).
- `cancel_step_guard`, `dropped_step_guard`, `impl_closed_by`, `deploy_closed_by_own_event`, `verif_closed_done_on_evidence_or_canceled`, `verif_canceled_on_word` — how implementation, deploy and verification issues close (P8, P9, P11, I1–I8).
- `push_only_for_s2`, `owed_never_pushes`, `pushed_act_not_on_push_forward`, `s6_flags_closable`, `closed_holding_silent_under_compliant` — the signal routes (S2, S3, S6).
- `n1_…` to `n5_…` — the negative controls: each shows a convention the rule replaces breaking an invariant.

To check the proofs, install elan, which reads its toolchain from `lean/lean-toolchain`, and run the build from the repository root. The first build clones epistemic-protocols from GitHub to fetch the audit, so it needs network:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
unfold/lean/extract.sh   # runs the Lean gate (scripts/lean-gate): lake build --wfail, an audit of axioms and imports, a kernel replay
```
