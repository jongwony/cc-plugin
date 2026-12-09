---
name: explain-pr
description: "Explain one pull request to the reader in front of you as a single board: an explanation around a drawn diff of the structure the PR reshapes. Use when the user asks to explain a PR or to see a change as a projection."
---

# Explain a PR

One board per PR: an explanation written by the sibling `explain` skill (`../explain/SKILL.md`: Four coordinates, Method, Bounds govern the prose), with one drawn diff of the structure the PR reshapes as its figure. No tracked file or branch of the examined repository changes.

## Prerequisites

- `projections` CLI on `PATH` (`projections --version`); install per https://github.com/githubnext/projections/blob/main/docs/agents/install.md.
- `python3` (the drawing script uses only the standard library; python.org or the system package manager).
- `git`, and for a PR the GitHub CLI `gh`, signed in (`brew install gh`, or https://cli.github.com).
- `rsvg-convert` for the render check (librsvg: `brew install librsvg`, or the distribution's `librsvg2-bin`); on macOS `qlmanage` is the built-in fallback.

## Pick the structure

- Read the diff first, and the PR's body where there is a PR. Name the one structure whose change is the PR's point: which inputs feed which checks, which components call which, which states lead to which. The figure answers the reader's question; a structure the PR merely touches is not it.
- Where two structures both carry the point, draw the one the reader's question reaches and say in the board that the other was left out.

## Extract, one-off

All of it in a directory of its own, `<run>` (`mktemp -d` under the session's scratch directory, outside the examined repository); `projections help authoring` holds the extractor protocol.

- Revisions, in `<repo>` (a local checkout of the change's repository; with none, a clone into `<run>`): for a PR, `gh pr view <n> -R <owner>/<repo> --json baseRefOid,headRefOid`, then fetch the base by its id and the head by its PR ref (`git -C <repo> fetch <remote> <baseRefOid> pull/<n>/head`). `<remote>` is `<repo>`'s remote whose URL names `<owner>/<repo>`, whatever its protocol or host, or with none the URL `gh repo view <owner>/<repo> --json url` gives; this holds from a fork checkout and after the base branch is gone. For a change with no PR, two commits the reader names; an uncommitted change is first committed on a scratch branch the reader agrees to, or not drawn. Resolve both to commit ids in `<repo>` (`git -C <repo> rev-parse <rev>^{commit}`) before anything below: `<base>` and `<head>` are those ids, and for a PR they bound its own change whether it is open or merged.
- Worktree at the head: `git -C <repo> worktree add --detach <run>/wt <head>`.
- Scaffold inside it, with an id the repository does not define (`explain-pr-<n>`, or `explain-pr-<short head sha>` with no PR; `projections list -C <run>/wt` shows the defined ones): `projections init -C <run>/wt <id> --language python --renderer graph --no-skill`, then add `"execution": {"scope": [...]}` to `.github/projections/<id>.json`, listing the files the extractor reads, or their directories (1 to 100 paths).
- Write a fresh extractor for this PR in `.github/projections/<id>/extract.py`. It is disposable: fit it to the code as it stands at base and head, nothing more.
  - IDs are stable names (`check:cwd`, `field:original_cwd`), never positions. No `previousIds` and no volatile declarations: the figure draws exact-ID changes only, so a rename shows as a removal plus an addition, and the explanation names it as a rename.
  - `data` holds rules as strings in readable words (`init.cwd is compared with the bound value`), not code expressions: a modified box shows its `data` as before -> after, and code there is unreadable to the reader.
  - A label is `name : meaning`: the extracted name, then the explainer's one-line reading of it; the name itself carries no ` : `. The figure draws the two differently, so interpretation never passes as extracted fact.
- Compare, with three dots so the comparison starts at the merge base: `projections compare -C <run>/wt <base>...<head> -p <id> --trust --definition-revision working-tree --no-cache --json --output <run>/cmp.json`. Check the change list against the diff read; where they disagree the extractor is wrong. A rerun after fixing it first removes `<run>/cmp.json` and `<run>/<id>.svg`: both tools refuse an existing output.

## Draw

- `python3 <this skill's directory>/scripts/draw_svg.py <run>/cmp.json <run>/<id>.svg --lang <reader's language: ko|en> --title "<PR number, or the range · structure>"`. Exit 0 wrote the SVG; 1 it could not be drawn or written, and stderr names the cause and the step to revisit; 2 refused before reading, and stderr says why. Where the comparison is empty because every structure that carries the PR's point is unchanged, the board says so and carries no figure.
- Look at it before the reader does: render it (`rsvg-convert -w 1600 <svg> -o <png>`, or `qlmanage -t -s 1600 -o <dir> <svg>`) and read the PNG. Labels must not overlap and every removed edge must be traceable to its ends.

## Present

The board goes out by the first of these that fits the host. Where it is a page, the page is one self-contained HTML file: the explanation around the SVG, inlined by a command (`cat`), never retyped.

- **A Slack-hosted agent**: a Slack canvas holding the explanation, with the figure attached as a PNG converted from the SVG. Unverified: whether a canvas embeds an uploaded image, and which SVG-to-PNG converter that host has.
- **A host with an artifact tool** (claude-artifacts `publish_files` after its `guide`, or the built-in Artifact tool): a new artifact per PR, the page written to the scratchpad the host names; where the tool refuses that path and accepts only the working folder, the page goes there and is deleted right after the publish. The reply links the page and carries a few-line summary.
- **Otherwise**: the page is a file outside `<run>` and the examined repository, its path given to the reader.

On every exit, published, failed or stopped, remove the worktree this run added (`git -C <repo> worktree remove --force <run>/wt`), then `<run>` once what must outlive it is out of it. No file of the run is left in the examined repository's working tree.
