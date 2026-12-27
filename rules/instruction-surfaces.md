---
paths:
  - "**/SKILL.md"
  - "**/CLAUDE.md"
  - "**/AGENTS.md"
  - "**/rules/**/*.md"
  - "**/*-rules/*.md"
  - "**/agents/**/*.md"
  - "**/references/**/*.md"
  - "**/output-styles/**/*.md"
  - "**/premise/**/*.md"
---

# Instruction surfaces

A surface's type is set by who reads it and when it enters that reader's context, not by its file format. Establish a surface's actual loading moment rather than reading it off the directory name or the extension. The earlier a surface enters, the less it carries: what it keeps, what moves to a surface read when the situation that needs it arises, and how its size is measured are set by epistemic-protocols `premise/instruction-authoring.md` §Inscription Economics.

## Types

- **Memory — loaded at every session start.** A `rules/*.md` with no `paths`, and the `CLAUDE.md` / `AGENTS.md` at or above the working directory. A rule is memory: the state and what it binds. A `description` — a skill's, an agent's, a plugin's — is startup-loaded whatever file it sits in, and is written to this type.
- **Skill — loaded on invocation or event.** A `SKILL.md` body, an agent file's body, model-visible hook output. Carry its share of the procedure, as `premise/instruction-authoring.md` §Inscription Economics places it, and the ground the event itself supplies, not the material it operates on.
  - A skill whose procedure is revised again and again, or that runs unattended on a schedule, carries its whole contract, situation-specific clauses included — the slow layer, what holds as models improve — as a Lean block in its `SKILL.md`: the model's judgments are `axiom`s, what the environment supplies is a parameter, and what the block defines is fixed by the contract and checked by its theorems. Its guarantees are theorems in a separate module that `lake build` compiles, and its prose holds only what lies outside the contract. The anatomy is epistemic-protocols `docs/formal-blocks.md` §Lean Notation.
- **Progressive disclosure — read when its situation arises.** `references/`, an agent-facing file a surface names as its read point, a nested `CLAUDE.md`, a `paths`-scoped rule (these two enter when Claude reads a matching file). Carry the procedure and the ground its situation needs.
  - `premise/` is the epistemic premise the agent loads; a change to it revises that premise.
- **Document — a person reads it to understand.** `preferences.md` §Externalization governs it.

## Form for the first three types

- Prose is one bullet per condition or moment, each naming the state, what triggers it, and the command or reference it resolves to. A skill's Lean contract block is its own form, under Types.
- No diagrams, no tables whose cells hold sentences, no narrative. A short lookup table (agent → mention → domain) is fine.
- Operative content only. How an entry came to be — its derivation, the alternative it displaced, the friction that admitted it — and the wording of an entry the surface no longer carries go to the ledger (commit message), in the change that lands them.
- Nothing a model reaches by inference — only values choi holds and facts the model cannot observe.
- What another surface, the harness, or the environment already supplies stays with that owner.
- A rule that only holds on choi's machine (local paths, local CLIs, user-installed plugins, harness tools) or carries private identifiers goes to the local, unpublished rules, not here.

## Where the ground is

Each line names the epistemic-protocols premise section that carries the concept in full; read it when the concept bears on the surface being written.

- Admitting a clause — `premise/instruction-authoring.md` §Override Gate (the obligation it serves, the friction observed)
- Removing before adding — `premise/instruction-authoring.md` §Subtraction at Revision Time, §Deletion by Default, Retention on Evidence (ablate, restore only what failed)
- Principle before example — `premise/instruction-authoring.md` §Zero-Shot Instruction Preference
- Positive statement before prohibition — `premise/instruction-authoring.md` §Prohibition Base Rate and White Bear Avoidance
- Two live instructions at one situation — `premise/instruction-authoring.md` §Conflicting Instructions (re-derive rather than append)
- One home per obligation — `premise/instruction-authoring.md` §No Duplication (MECE)
- Inscribing only the slow layer — `premise/instruction-authoring.md` §Inscription Economics (volatility, loading moment)
- Narrowing the domain rather than writing in the answer — `premise/specification-and-judgment.md` §What a Type Layer Does on the Indeterminate Side, §Unobserved Failure Cases, §Cases in Place of a Judgment