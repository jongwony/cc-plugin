---
name: unfold
description: |
  This skill should be used at the two moments in multi-PR / multi-project
  work where a hand belongs on the unit's chart in Linear: "이 길로 가는 이유
  기록" / "결정 남겨줘" / "log this decision" (decide), "열린 것들 축으로
  묶어줘" / "축 정리" / "collapse the open questions" (group). Also applies
  without being named: when the accumulated context and the utterance show an
  intent to write to a repository, the unit's chart is read before the first
  write — matched against the catalog of projects, open and closed, that one
  chart and nothing beside it. Writes ONLY structure and decisions, never
  status — except a backfilled issue's initial state, closing an issue no PR
  completes, and the state writes the host's promise-unit rule gives a session
  (an act issue's answer, the project's state, a chart's move with its emptied
  carrier's close, a dated status update). Invoked as /unfold [moment]
  [project].
---

# Unfold — Writing the unit's chart in Linear

A unit of work — one promise — is one Linear project, and its chart lives
outside the codebase: the project description, whose five sections say what is
wanted, why, under which constraints, and what is still open, and the
project's decision comments, which say where the direction stands now. The
project is the slow layer over its issues: it is created with its first issue
and closes and reopens as the host's promise-unit rule says. This skill covers
the two moments where a human hand belongs on that chart — a decision and a
regrouping of the open set — and the writes two procedures make: closing and
reopening the project, and the dated status update.

Reading the chart on its own is outside this skill; the adopting host carries
that on its always-loaded surface, together with the rule that makes a promise
a project. What is here is the convention for writing — the shape of a decision
line, what the cull drops, the state/structure boundary — and the read each
write needs first.

## Core rule — pace layering

- **Write only structure and decisions**: a project created with its first
  issue, new workstream issues, `blockedBy` edges, runbook documents, one-line
  decision comments, a regrouped Open questions section and the relocation of
  an item that regrouping releases — into another section of the same project
  description, or into the issue or document that item belongs to.
- **Read at need, never cache-and-trust**: issue status and milestone progress
  % are system-maintained. Dependency edges are not — they are stored
  structure, written by hand under the bullet above. A write reads what it is
  about to change, immediately before changing it.
- **An issue completes on one PR's merge**: under the team's default Git
  mapping, a merge moves to Done every issue its PR closes — one named in
  its branch or title, or after a closing word in its description — so a new
  workstream issue carries only completion criteria that merge satisfies.
  Work complete only after a merge — a measurement, a shadow comparison, a
  post-deploy check, an alert test — is its own issue: a sibling with a
  `blockedBy` edge on the implementation issue, or where the host's
  promise-unit rule places it, not a sub-issue, since parent-to-child
  auto-complete can close a sub-issue with its parent. An issue whose criteria would mix the two is split before it is
  written.
- **The issues that keep a project open exist before the step they follow or
  gate**: the ladder steps the promise's end condition calls for (deploy,
  verification) are issues created before the implementation issue they
  follow merges, and every act of the user's a step waits on (a go-ahead, a
  decision) is an issue created before that step — a production go-ahead
  before the step that reaches production, as the host's promise-unit rule
  keys it.
- **Never hand-write state**: do not set issue status, milestone completion,
  project health, or live-system facts (deploy/image existence) in Linear.
  Status flows from PR events; live facts are read from their source (CI,
  registry, ArgoCD) at need. Hand-mirrored state drifts, and stale state read
  back as "the whole picture" pollutes downstream judgment. Three exceptions:
  - the initial state of a backfilled issue — one created for work finished
    before the issue existed — set once at creation, after which automation
    owns it;
  - the close of an issue no PR completes — the post-merge work above, which
    the session makes once every completion criterion on it is verified and
    the evidence is on the issue, then reports, a criterion left unverified
    keeping it open;
  - the state writes the host's promise-unit rule (cc-plugin
    `rules/promise-unit.md`) gives a session: an act issue's Done or Canceled
    once the user's answer is recorded on it, a project's state at creation
    and at its close and reopen, a chart's move from the issue carrying it to
    the project with the close of that emptied carrier issue
    (`references/moments.md` §Close and reopen), and a dated project status
    update (`references/moments.md` §Status update) that carries the prior
    update's health unchanged, which a later reader takes as a dated
    briefing rather than current truth.

## Invocation

`/unfold [moment] [project]` — both arguments optional.

| Moment | Aliases (EN / KO) | Kind |
|---|---|---|
| `decide` | decision, path, 결정, 왜 이 순서 | **write** (one comment) |
| `group` | axes, collapse, regroup, 축 정리, 정렬, 묶기 | **write** (open-set regroup) |

- The close and reopen writes and the status update in
  `references/moments.md` are procedures the host's rule fires, not `/unfold`
  moments.
- No moment argument: infer from the utterance. A direction being chosen is
  `decide`; an accumulated open set being collapsed into axes is `group`.
  Genuinely ambiguous → name the candidates and ask once.
- Korean voice input is expected — match aliases semantically, not literally.
- **Write-intent trigger.** When the accumulated context and the utterance
  show an intent to write to a repository — an edit, a branch, a worktree, a
  spawn — and no chart is open for that unit yet, the unit's chart is read
  before the first write, resolved by catalog match (below). Recognizing that
  intent is the work, so the trigger belongs where the intent forms, not where
  a write executes: this skill states the trigger and delivers it nowhere, and
  a host that wants it to fire unasked binds it on an always-loaded surface of
  its own.
- **When a PR merges, the chart of the project its issue belongs to is tidied
  in the same pass.** Which session closes or reopens a project, and when, is
  the host's promise-unit rule's — a reopen only where the session's own
  attach or close left a closed project holding an open issue; the writes are
  `references/moments.md` §Close and reopen. Like the write-intent trigger,
  these fire unasked only where a host binds them on an always-loaded
  surface.

## Project resolution

Resolve the target Linear project in this order; never hardcode project IDs:

1. Explicit `[project]` argument (name, ID, URL, or slug).
2. Infer from the working repo: take the current worktree/branch's issue
   identifier (like `FD-123`) and read its project (`get_issue`); without one,
   query `list_projects` with the git repo directory name.
3. **Catalog match** (the write-intent path, and the fallback when 1–2 give
   nothing): the catalog is the user's projects — the open ones first, then
   the closed ones (completed or canceled), plus a project the accumulated
   context and utterance make plainly relevant. Match the intent against that
   catalog; one match opens that chart, a closed project's included — its
   state changes only as the host's rule says. No match: the work starts a
   new project with its first issue, as a structure write, draft first —
   `save_project` with `name`, `addTeams`, `labels` carrying the area label,
   `description` carrying the chart and `state: "started"`, then `save_issue`
   with `project` set to the returned project and `id` where an issue already
   tracks the work, else `team` and a `title` drafted from the intent; a retry
   attaches the issue to the project already created. The chart just written
   is the pre-write read. Never open a neighbour's chart instead.
4. Still ambiguous: list the candidates and ask once. The resolved chart is
   reused while the write target and the intent stay the same unit; a switch
   to another repository or another unit re-runs the match, because a chart
   that is open is not thereby the chart this write belongs to.

## Tool loading

Linear's MCP tools are deferred in most sessions, and their names carry a
server prefix (`mcp__<server>__<tool>`) that differs by host and by how the
server was added. Before the first call, find them with a ToolSearch keyword
search on "linear" and load only what the moment needs, among `list_projects`,
`get_project`, `save_project`, `list_issues`, `get_issue`, `list_comments`,
`list_documents`, `save_comment`, `save_issue`, `save_document`,
`get_status_updates`, `save_status_update`. Where a session has more than one
Linear server, use the one for the unit's workspace, as the host's
instructions name it; a write moment needs a server that exposes the write
tools.

## Moment routing (summary)

Detailed per-moment procedures and write templates live in
`references/moments.md` — consult it when executing a moment. Summary:

| Moment | Reads | Writes | Emit |
|---|---|---|---|
| `decide` | the chart | `references/moments.md` §decide | one-line decision log, at the moment the direction changes |
| `group` | the chart, plus each relocation destination | `references/moments.md` §group | axes each naming what it absorbed, and every non-axis with its disposition |
| close and reopen | the project's issues and lifecycle lines | `save_comment`, `save_project`, `save_issue` | a 종료 or 재개 line and the project's state |
| status update | as the host's trigger names | `save_status_update` | a dated briefing, where the host calls for one |

## Output discipline

- Every write moment drafts first and culls the draft before anything is
  written. Where the adopting host's always-loaded surface grants standing
  authorization for that write — an approval given when the work was set up,
  or a class of writes the host lets proceed — the session applies the cull,
  writes, and reports what was written. Otherwise the draft is shown and
  written only on user confirmation (a decision comment and a regrouped open
  set are outward, team-visible acts), and the
  user culls it. In both branches three reasons drop a line: it is derivable by reasoning from what is already recorded, it
  is the product of a mechanical fix rather than a choice, or it does not
  match the unit's intent. Derivability drops an assertion, never a
  representation a moment is required to produce: a `group` axis, the list
  of what it absorbed, and who settles it are carried over from the
  originals by construction, and that is what they are for; a 종료 or 재개
  line is such a representation too.
- When the pre-write read reveals stale structure (an edge or runbook
  contradicting reality), surface it as a proposed structure fix — do not
  silently rewrite.

## Additional Resources

- **`references/moments.md`** — the pre-write chart read, the `decide` and
  `group` procedures, the close and reopen writes and the status update, the
  decision, axis and 종료/재개 templates, and the field caveats that bound
  what may be written.
