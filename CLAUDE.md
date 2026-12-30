# CLAUDE.md

## Northstar

This repository is an **Extended Mind** — a space that extends my present
understanding. The only constant is that understanding; skills are provisional
artifacts, born and dying along the hermeneutic circle. When anything conflicts,
one measure decides: **fidelity to present understanding outranks artifact
continuity.**

## Architecture

A plugin marketplace, layered by how often each layer changes: the one that
changes least sits at the bottom and each more frequently changed one is
composed on top of it — code (`scripts/`) at the bottom, procedure (`SKILL.md`,
`agents/*.md`, `references/`) above it, and data (the manifests) on top:

- `.claude-plugin/marketplace.json` — plugin list + source paths

## Revising a surface

Changing anything `rules/instruction-surfaces.md` types as memory, skill or
progressive disclosure — in the file that holds it or in code here that emits it
— is a revision of a durable instruction layer, which is the moment
`premise/instruction-authoring.md` governs — the premise layer the
epistemic-protocols `premise` plugin delivers, not a path in this repository; read
it before drafting the change. A change to `duet-rules/duet.md`, or to a
`rules/preferences.md` section that `scripts/install-rules.md` §Claude Duet
maps, also follows `scripts/install-rules.md` §Claude Duet.

## Conventions

- **Helper scripts.** Whatever runtime a script needs is a prerequisite rather
  than a vendored artifact: the skill says so, and says how to install it.
- **Plugin or project skill.** A skill for occasional use is a project skill,
  `.claude/skills/<name>/`, seen only by sessions opened in this repository; one
  in everyday use is a plugin.
- **Agent vs Skill.** Agent = how to behave (principles, boundaries, error
  philosophy). Skill = what to do (workflow, procedures, commands).
- **Branch naming.** The issue identifier a branch carries (`rules/promise-unit.md`)
  takes the form `roo-39-description`, or follows a type prefix where one is used.
- **Importing external-tool capability into a plugin — 3 tests, all required.** (1)
  *Irreducibility*: not reproducible from existing primitives (ergonomic wrappers
  stay inside scripts). (2) *Environment neutrality*: a protocol-level capability
  that works without the originating tool installed. (3) *SSOT respect*:
  authoritative state is reached through its authoritative path — the source owns
  get/set/clear rather than a mirror.

## Versioning

Logic SSOT: `.githooks/check-version-bump.sh` (pure bash), which also holds the
exception list. Two entry points call it, and they share the rule while differing
in baseline: the local pre-commit hook compares the staged index against `HEAD`,
CI (`.github/workflows/version-bump-check.yml`, the real gate; not bypassable)
against the merge-base with the PR base. A later commit on a branch therefore
needs its own bump to pass the hook after CI is already satisfied by an earlier
one, so such a branch carries one bump per such commit.

## Install

Every plugin in the marketplace, for Claude Code:

```bash
curl -fsSL https://raw.githubusercontent.com/jongwony/cc-plugin/main/scripts/install.sh | bash
```

## Workflow

Test inside Claude Code: `/plugin marketplace add <repo>`, then `/plugin install
{plugin}`.
