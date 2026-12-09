# unfold

unfold writes to a unit's chart in Linear at two moments. When the direction changes, it records the decision. When open questions pile up, it groups them into axes and names what each axis absorbed. It asks the user what they settled instead of guessing. It reads the unit's chart before the first write. It writes only structure and decisions, never status, except that it closes a post-merge issue after it has verified every criterion of that issue.

## Lean model

`lean/PromiseUnit/Model.lean` is a Lean 4 model of the promise-unit rule for managing work in Linear: one promise is one Linear project. The skill as it ships still keeps a unit's chart on the root issue of its project; the model describes the rule, not the skill. The model has three state machines: the promise project, the pair of an implementation issue and its post-merge verification, and the signal routes that reach choi (push, morning brief, silent). `lean/transitions.md` is the transition table the model reads; the model's docstrings cite its rows.

The theorems prove these properties:

- A project closes only when it held at least one issue and holds none open.
- A closed project reopens only when an issue that serves the same promise attaches.
- A merge or deploy that reaches production runs only after choi closes the latest go-ahead for that step as Done. A refusal (Canceled) blocks the step.
- A verification, a deploy or an implementation issue closes Canceled only through its own cancel event on choi's recorded word, and a verification closes Done only on its evidence.

The cancel's guard also requires that choi refused a step the issue is gated by; runs pin that guard (`cancel_needs_refusal`, `unrelated_refusal_cannot_cancel`), but no general theorem states it.

Negative controls show that each convention the rule replaces breaks one of these properties.

To check the proofs, install elan, which reads its toolchain from `lean/lean-toolchain`:

```bash
curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf | sh   # installs elan (lean + lake)
source "$HOME/.elan/env"   # puts lean and lake on PATH in this shell
unfold/lean/extract.sh   # lake build --wfail
```
