# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves the contract's guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Six cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry`, `no_qualifying_exit_in_A`, `exit_requires_fresh_dual_B` and `split_consult_only_in_B`. Three cover the exit's fit pass, which the block reads only as the judgment `FitSupportsExit` over the `/contextualize` call: `fit_outside_round_findings`, `qualifying_exit_rests_on_fit` and `withheld_exit`. Three cover the per-PR state file, read as the fold of its writes: the link count per chain (`first_link_starts_chain`, `link_adds_one`), one answer per chain's decision, so at most one delegated answer (`delegated_answer_once`), and the persistence of what is written (`Store.keeps_run`, `store_keeps_prefix`); they say nothing about how the file is read from or written to disk. The module also checks at build time that `Converged` and `Settled` depend on no judgment of the fit pass. They make no claim that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then lake build --wfail
```
