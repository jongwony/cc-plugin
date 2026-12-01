# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves twenty-four guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Six cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry`, `no_qualifying_exit_in_A`, `exit_requires_fresh_dual_B` and `split_consult_only_in_B`. Five cover the exit's fit pass: `fit_outside_round_findings`, `fit_decisions_keep_converged`, `qualifying_exit_rests_on_fit`, `withheld_exit` and `changed_blocks_merge`. Thirteen cover chains of loop-introduced defects, delegated answers, the beyond-the-ask list and the per-PR state file: `first_link_starts_chain`, `first_link_not_chain_decided`, `second_link_decides`, `spent_chain_writes_no_more`, `user_answers_reach`, `delegated_answer_once`, `delegated_answer_stays_consumed`, `closed_list_writes_nothing_beyond`, `open_risk_waits`, `independent_site_written`, `dependent_site_waits`, `close_once` and `Store.keeps_run`. The module also checks at build time that `Converged` and `Settled` depend on no judgment of the fit pass. They make no claim that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then lake build --wfail
```
