# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves the contract's guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Six cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry`, `no_qualifying_exit_in_A`, `exit_requires_fresh_dual_B` and `split_consult_only_in_B`. Five cover the exit's fit pass: `fit_outside_round_findings`, `fit_decisions_keep_converged`, `qualifying_exit_rests_on_fit`, `withheld_exit` and `changed_blocks_merge`. Three prove draft-r12's four guarantees for the per-PR state file, read as the fold of its writes: across any sequence of writes no chain loses a link, a chain's delegated answer once recorded stays recorded, and the recorded-batch flag stays set (`Store.keeps_run`); a second `Event.answer` on a chain whose delegated answer is recorded leaves the store unchanged (`delegated_answer_once`); and what any prefix of the writes holds, the whole file keeps (`store_keeps_prefix`). They say nothing about how the file is read from or written to disk. The module also proves `decided_stage_decides`, `settled_decision_applies`, `open_risk_waits`, `user_held_waits`, `after_batch_not_written`, `batch_candidate_waits_for_user` and `spent_or_departing_takes_user`, which only characterize the definitions of `handling` and `answerer`. It checks at build time that `Converged` and `Settled` depend on no judgment of the fit pass. None of this claims that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then lake build --wfail
```
