# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves twenty-nine guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Six cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry`, `no_qualifying_exit_in_A`, `exit_requires_fresh_dual_B` and `split_consult_only_in_B`. Five cover the exit's fit pass: `fit_outside_round_findings`, `fit_decisions_keep_converged`, `qualifying_exit_rests_on_fit`, `withheld_exit` and `changed_blocks_merge`. Eleven cover how `handling` and `answerer` treat chains of loop-introduced defects, delegated answers, open risks and the closed beyond-the-ask list, and which sites an apply pass writes: `first_link_not_chain_decided`, `second_link_decides`, `spent_chain_writes_no_more`, `answered_link_not_applied_alone`, `user_answers_reach`, `open_risk_waits`, `user_held_waits`, `closed_list_writes_nothing_beyond`, `independent_site_written`, `dependent_site_waits` and `delegated_answer_once`. Seven cover the store's writes (`Store.step`) and the store `handling` reads, which is the fold of what was written: `first_link_starts_chain`, `close_once`, `Store.keeps_run`, `delegated_answer_stays_consumed`, `store_keeps_prefix`, `written_answer_stays_consumed` and `written_spent_writes_no_more` — across any sequence of writes, a restore among them, a closed list stays closed and no chain loses a link or takes back its answer. They say nothing about how the state file is read from or written to disk. The module also checks at build time that `Converged` and `Settled` depend on no judgment of the fit pass. They make no claim that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then lake build --wfail
```
