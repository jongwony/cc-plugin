# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves the contract's guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Six cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry`, `no_qualifying_exit_in_A`, `exit_requires_fresh_dual_B` and `split_consult_only_in_B`. Five cover the exit's fit pass: `fit_outside_round_findings`, `fit_decisions_keep_converged`, `qualifying_exit_rests_on_fit`, `withheld_exit` and `changed_blocks_merge`. Five cover what `handling` leaves unwritten: `decided_stage_decides` (a chain's second link, a link departing from its chain's answer and a spent chain's finding are decisions while nothing settles them), `open_risk_waits`, `user_held_waits`, `after_batch_not_written` and `batch_candidate_waits_for_user`. Two cover the per-PR state file as the fold of its writes: `Store.keeps_run` and `store_keeps_prefix` (across any sequence of writes, the user's recorded batch stays recorded, and no chain loses a link or takes back its delegated answer); they say nothing about how the file is read from or written to disk. The module also proves `spent_or_departing_takes_user` and `delegated_answer_once`, which only characterize definitions. It checks at build time that `Converged` and `Settled` depend on no judgment of the fit pass. None of this claims that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then lake build --wfail
```
