---
name: explain-pr
description: "Explain one pull request to the reader in front of you. Use when the user asks to explain a PR, or to see a PR or two commits as a projection."
---

# Explain a PR

One board per PR: an explanation written by the sibling `explain` skill (`../explain/SKILL.md`: Four coordinates, Method, Bounds govern the prose), with one drawn diff of the structure the PR reshapes as its figure. No tracked file or branch of the examined repository changes.

## Prerequisites

- `projections` CLI on `PATH` (`projections --version`); install per https://github.com/githubnext/projections/blob/main/docs/agents/install.md.
- `python3` (the spec script uses only the standard library; python.org or the system package manager).
- `git`, and for a PR the GitHub CLI `gh`, signed in (`brew install gh`, or https://cli.github.com).
- `rsvg-convert` for the render check (librsvg: `brew install librsvg`, or the distribution's `librsvg2-bin`).

## Pick the structure

- Read the diff first, and the PR's body where there is a PR. Name the one structure whose change is the PR's point: which inputs feed which checks, which components call which, which states lead to which. The figure answers the reader's question; a structure the PR merely touches is not it.
- Where two structures both carry the point, draw the one the reader's question reaches and say in the board that the other was left out.

## Extract, one-off

All of it in a directory of its own, `<run>` (`mktemp -d` under the session's scratch directory, outside the examined repository); `projections help authoring` holds the extractor protocol.

- Revisions, in `<repo>`, a local checkout of the change's repository: for a PR, `gh pr view <n> -R <owner>/<repo> --json baseRefOid,headRefOid`, then fetch the base by its id and the head by its PR ref from the remote that points at `<owner>/<repo>` (`git -C <repo> fetch <remote> <baseRefOid> pull/<n>/head`). For a change with no PR, two commits the reader names. Resolve both to commit ids in `<repo>` (`git -C <repo> rev-parse <rev>^{commit}`) before anything below: `<base>` and `<head>` are those ids, and for a PR they bound its own change whether it is open or merged.
- Worktree at the head, with nothing checked out, so no hook, filter or file of the examined revisions runs or is read there; the extraction reads both revisions from Git: `git -C <repo> worktree add --no-checkout --detach <run>/wt <head>`.
- Scaffold inside it with the id `explain-pr-<n>`, or `explain-pr-<short head sha>` with no PR: `projections init -C <run>/wt <id> --language python --renderer graph --no-skill`, then add `"execution": {"scope": [...]}` to `.github/projections/<id>.json`, listing the files the extractor reads, or their directories.
- Write a fresh extractor for this PR in `.github/projections/<id>/extract.py`. It is disposable: fit it to the code as it stands at base and head, nothing more.
  - No `previousIds` and no volatile declarations: the figure draws exact-ID changes only, so an ID change shows as a removal plus an addition, and the explanation names it as a rename. No `confidence`: the spec does not diff it.
  - A label is the extracted name alone. `data` holds rules as strings in readable words (`init.cwd is compared with the bound value`), not code expressions: a modified box shows its `data` as before -> after, and code there is unreadable to the reader.
- Compare: `projections compare -C <run>/wt <range> -p <id> --trust --definition-revision working-tree --no-cache --json --output <run>/cmp.json`, where `<range>` is `<base>...<head>` for a PR (from the merge base) and `<base>..<head>` for two commits the reader names. Check the change list against the diff of the same range; where they disagree the extractor is wrong.

## Draw

- `python3 <this skill's directory>/scripts/diff_spec.py <run>/cmp.json <run>/spec.json` writes what the figure shows (its docstring holds the shape and the exit codes); where it fails, stderr names the cause and the step to revisit. An empty spec leaves the figure nothing to draw: the board explains the change from the diff, without a figure.
- Draw `<run>/<id>.svg` from the spec yourself, in the reader's language, titled with the PR number or the range and the structure:
  - added green solid, removed red dashed (a rewired edge's old route, from its from/to fields, among them), modified amber, context grey; every field the spec gives an item is drawn — a modified item's as before -> after, an added item's on its after side, a removed item's on its before side;
  - a field's absent side as —, a removed value struck through;
  - each item's extracted name in monospace (an edge without a label is named by its kind), and beside it your one-line reading of it, written now, in light italic, so interpretation never passes as extracted fact;
  - a legend of those marks, and `hidden` as a footer note.
- Look at it before the reader does: render it (`rsvg-convert -w 1600 <svg> -o <png>`), read the PNG, and redraw until no label overlaps another mark and every removed edge is traceable to its ends; where one figure cannot carry the structure, pick a smaller structure and extract again.

## Present

The board goes out by the first of these that fits the host; the figure is in it only where Draw made one. Where it is a page, the page is one self-contained HTML file: the explanation around the SVG, inlined by a command (`cat`), never retyped.

- **A Slack-hosted agent**: a Slack canvas holding the explanation, with the figure attached as the PNG Draw rendered. Unverified: whether a canvas embeds an uploaded image.
- **A host with an artifact tool** (claude-artifacts `publish_files` after its `guide`, or the built-in Artifact tool): a new artifact per PR, the page written to the scratchpad the host names, or to the working folder where the tool accepts only that, and then removed with the run. The reply links the page and carries a few-line summary.
- **Otherwise**: the page is a file outside `<run>` and the examined repository, its path given to the reader.

On every exit, published, failed or stopped, remove the worktree this run added (`git -C <repo> worktree remove --force <run>/wt`) and any page it staged in the working folder, then `<run>` once what must outlive it is out of it.
