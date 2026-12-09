---
name: explain-pr
description: "Explain one pull request to the reader in front of you as a single board: the structure the PR reshapes, extracted with a one-off Projections definition and drawn as an SVG node/edge diff, inside an explanation. Use when the user asks to explain a PR or to see a change as a projection."
---

# Explain a PR

One board per PR: an explanation written by the sibling `explain` skill (`../explain/SKILL.md`: Four coordinates, Method, Bounds govern the prose), with one drawn diff of the structure the PR reshapes as its figure. Nothing is written into the examined repository.

## Prerequisites

- `projections` CLI on `PATH` (`projections --version`); install per https://github.com/githubnext/projections/blob/main/docs/agents/install.md.
- `python3` (the drawing script uses only the standard library).
- `rsvg-convert` for the render check (librsvg: `brew install librsvg`, or the distribution's `librsvg2-bin`); on macOS `qlmanage` is the built-in fallback.

## Pick the structure

- Read the PR's diff and body first. Name the one structure whose change is the PR's point: which inputs feed which checks, which components call which, which states lead to which. The figure answers the reader's question; a structure the PR merely touches is not it.
- Where two structures both carry the point, draw the one the reader's question reaches and say in the board that the other was left out.

## Extract, one-off

All of it in the session's scratch directory, outside any repository under `~/github`; `projections help authoring` holds the extractor protocol.

- Revisions: `gh pr view <n> --json baseRefName,headRefOid`; fetch both (`git -C <repo> fetch origin <baseRefName> pull/<n>/head`). `<base>` is `origin/<baseRefName>`, `<head>` the `headRefOid`.
- Worktree at the head: `git -C <repo> worktree add --detach <scratch>/wt <head>`.
- Scaffold inside it: `projections init -C <scratch>/wt <id> --language python --renderer graph --no-skill`, then add `"execution": {"scope": [...]}` to `.github/projections/<id>.json`, listing the files the extractor reads.
- Write a fresh extractor for this PR in `.github/projections/<id>/extract.py`. It is disposable: fit it to the code as it stands at base and head, nothing more.
  - IDs are stable names (`check:cwd`, `field:original_cwd`), never positions.
  - `data` holds rules in readable words (`init.cwd is compared with the bound value`), not code expressions: a modified box shows its `data` as before -> after, and code there is unreadable to the reader.
  - A label is `name : meaning`: the extracted name, then Claude's one-line reading of it. The figure draws the two differently, so interpretation never passes as extracted fact.
- Compare, with three dots so the comparison starts at the merge base: `projections compare -C <scratch>/wt <base>...<head> -p <id> --trust --definition-revision working-tree --json --output <scratch>/cmp.json`. Check the change list against the diff read; where they disagree the extractor is wrong.
- Remove the worktree: `git -C <repo> worktree remove --force <scratch>/wt && git -C <repo> worktree prune`.

## Draw

- `python3 <this skill's directory>/scripts/draw_svg.py <scratch>/cmp.json <scratch>/<id>.svg --lang <reader's language: ko|en> --title "<PR number · structure>"`. Exit 0 wrote the SVG; 1 the comparison could not be drawn (fix the extractor or the JSON path); 2 refused before reading (arguments, missing input, existing output).
- Look at it before the reader does: render it (`rsvg-convert -w 1600 <svg> -o <png>`, or `qlmanage -t -s 1600 -o <dir> <svg>`) and read the PNG. Labels must not overlap and every removed edge must be traceable to its ends.

## Present

- **Claude Code and the Claude apps**: a new claude.ai artifact per PR (claude-artifacts `publish_version`; call its `guide` first). The SVG inline, the explanation around it per the `explain` skill, a short reading key (colours, monospace vs light italic, hidden count). The reply links the page and carries a few-line summary.
- **A Slack-hosted agent (Doge)**: a Slack canvas holding the explanation, with the figure attached as a PNG converted from the SVG. Unverified: whether a canvas embeds an uploaded image, and which SVG-to-PNG converter that host has.
- Remove the scratch directory once the board is published.
