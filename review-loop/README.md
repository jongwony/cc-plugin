# review-loop

## The contract's guarantees

`lean/ReviewLoop/Theorems.lean` proves the contract's guarantees against a module generated from the Lean block in `skills/review-loop/SKILL.md`. Four cover the rounds: `A_shrinks`, `one_way_handoff`, `direct_B_entry` and `split_consult_only_in_B`. Two tie readiness to a fresh review: `no_qualifying_exit_in_A` and `exit_requires_fresh_dual_B`. Three cover the clearance, one axis read through the judgment `FitSupportsExit` over the `/contextualize` call: `clearance_by_qualifies`, `qualifying_exit_rests_on_fit` and `withheld_exit`. Six cover the moves between the stages of the unit that merges: `route` itself never exits, only a move does (`route_live`), only `fit` and `stop` reach an exit (`exit_moves`, `qualifying_exit_only_by_fit`), the exit reached agrees with `exitAs` (`exited_agrees`), no run of moves leaves an exit (`exited_final`), and a head awaiting review, one moved outside a writer pass included, reaches a clearance that grants the landing only through a round recorded on the head then current (`landed_then_reviewed`). One covers the judgments: where the grant or the user's own words settle every judgment the loop met, nothing blocks the merge and only carried work is owed after it (`settled_judgments_neither_block_nor_owe`), which follows from the definitions and breaks the build if they change to let a settled judgment block or owe. The module also checks at build time that `ReadyToExit` depends on no judgment of the fit pass. They make no claim that the loop as a whole terminates. To check them, install elan, which reads its toolchain from `lean/lean-toolchain`. The first build clones epistemic-protocols from GitHub to fetch the audit, so it needs network:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
review-loop/lean/extract.sh   # writes lean/.contract/ from SKILL.md, then runs the Lean gate (scripts/lean-gate): lake build --wfail, an audit of axioms and imports, a kernel replay
```
