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

- Read the diff first, and the PR's body where there is a PR. Name the one structure whose change is the PR's point: which inputs feed which checks, which components call which, which states lead to which. A structure the PR merely touches is not it.
- Where two structures both carry the point, draw the one the reader's question reaches and say in the board that the other was left out.

## Extract, one-off

All of it in a directory of its own, `<run>` (`mktemp -d` under the session's scratch directory, outside the examined repository).

- Revisions live in `<checkout>`, a local checkout of the change's repository (where there is none, a clone, `git clone --no-checkout <url> <run>/repo`, removed with `<run>`), fetched from its remote that points at `<owner>/<repo>`, or where none does from its URL (`gh repo view <owner>/<repo> --json url -q .url`), which adds no remote.
- A PR: `gh pr view <n> -R <owner>/<repo> --json baseRefName,headRefOid`, the base branch's current tip (`git -C <checkout> ls-remote <remote-or-url> refs/heads/<baseRefName>`), then both fetched (`git -C <checkout> fetch --no-write-fetch-head --refmap= <remote-or-url> <base point> pull/<n>/head`); `<base>` is that point and `<head>` the `headRefOid`.
- Where `ls-remote` prints nothing, or the default's `git -C <checkout> -c core.quotePath=false diff --name-only <base>...<head>` differs from `gh pr diff <n> -R <owner>/<repo> --name-only` (a merged PR), ask the reader which base point they want; a base point named by ref is resolved with `git -C <checkout> ls-remote` like the tip before it is fetched.
- A change with no PR: two commits the reader names.
- Resolve both to commit ids in `<checkout>` (`git -C <checkout> rev-parse <rev>^{commit}`) before anything below.
- Worktree at the head, with nothing checked out, so no hook, filter or file of the examined revisions runs or is read there; the extraction reads both revisions from Git: `git -C <checkout> worktree add --no-checkout --detach <run>/wt <head>`.
- Scaffold inside it with the id `explain-pr-<n>`, or `explain-pr-<short head sha>` with no PR: `projections init -C <run>/wt <id> --language python --renderer graph --no-skill`.
- Write a fresh extractor for this PR in `<run>/wt/.github/projections/<id>/extract.py`. It is disposable: fit it to the code as it stands at base and head, nothing more.
  - It reads the revision's files through `request.files()` and `request.root` and never imports or runs them, and the definition keeps the scaffold's `extractor.access: files`, so no examined code or prepare step runs under `--trust`.
  - No `previousIds` and no volatile declarations: the figure draws exact-ID changes only, so an ID change shows as a removal plus an addition, and the explanation names a rename only where the diff shows one. No `confidence`: the spec does not diff it.
  - A label is the extracted name alone. `data` holds rules as strings in readable words (`init.cwd is compared with the bound value`), not code expressions.
- Compare: `projections compare -C <run>/wt <range> -p <id> --trust --definition-revision working-tree --no-cache --json --output <run>/cmp.json`, where `<range>` is `<base>...<head>` for a PR, whatever its base point (from the merge base), and `<base>..<head>` for two commits named without one. A re-extraction edits the existing extractor and first removes `<run>/cmp.json`, which compare will not overwrite.

## Draw

- `python3 <this skill's directory>/scripts/diff_spec.py <run>/cmp.json <run>/spec.json` writes what the figure shows (its docstring holds the shape and the exit codes). Check the spec's changed items against the diff of the range in use: where the spec misses a change in the selected structure, the extractor is wrong. An empty spec over a matching range leaves the figure nothing to draw: the board explains the change from the diff, without a figure.
- Draw `<run>/<id>.svg` from the spec yourself, in the reader's language, titled with the PR number or the range and the structure:
  - added green solid, removed red dashed (a rewired edge's old route among them, each end from `fields`' before side where it moved, else the edge's current end), modified amber, context grey; every field the spec gives an item is drawn — a modified item's as before -> after, an added item's on its after side, a removed item's on its before side;
  - a field's absent side as —, a removed value struck through;
  - each node's extracted name in monospace and beside it your one-line reading in light italic; a node without a label is named by its id, an edge by its label, or by its kind where it has none;
  - a legend of those marks, and `hidden` as a footer note.
- Look at it before the reader does: render it (`rsvg-convert -w 1600 <svg> -o <png>`), read the PNG, and redraw until no label overlaps another mark, every removed edge is traceable to its ends, and the drawn values and arrow ends match `<run>/spec.json`; where one figure cannot carry the structure, pick a smaller structure and extract again.

## Present

The board goes out by the first of these that fits the host. Where it is a page, the page is one self-contained HTML file: the explanation, around the SVG where Draw made one, inlined by a command (`cat`), never retyped.

- **A Slack-hosted agent**: a Slack canvas holding the explanation, with the PNG Draw rendered attached where there is one. Unverified: whether a canvas embeds an uploaded image.
- **A host with an artifact tool** (claude-artifacts `publish_files` after its `guide`, or the built-in Artifact tool): a new artifact per PR, the page written to the scratchpad the host names, or to the working folder where the tool accepts only that, and then removed with the run. The reply links the page and carries a few-line summary.
- **Otherwise**: the page is a file outside `<run>` and the examined repository, its path given to the reader.

On every exit, published, failed or stopped, remove the worktree this run added (`git -C <checkout> worktree remove --force <run>/wt`) and any page it staged in the working folder, then `<run>` once what must outlive it is out of it.
