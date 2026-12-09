---
name: unfold
description: |
  This skill should be used at the two moments in multi-PR / multi-project
  work where a hand belongs on the unit's chart in Linear: "이 길로 가는 이유
  기록" / "결정 남겨줘" / "log this decision" (decide), "열린 것들 축으로
  묶어줘" / "축 정리" / "collapse the open questions" (group). Also applies
  without being named: when the accumulated context and the utterance show an
  intent to write to a repository, the unit's chart is read before the first
  write — found by the host's lookup over projects and project-less issues
  carrying a chart, that one chart and nothing beside it. Writes ONLY structure and decisions, never
  status — except a backfilled issue's initial state, closing an issue no PR
  completes, and the state writes the host's promise-unit rule gives a
  session. Invoked as /unfold [moment] [project].
---

# Unfold — Writing the unit's chart in Linear

A unit of work — one promise — is one Linear project, and its chart lives
outside the codebase: the project description, whose five sections say what is
wanted, why, under which constraints, and what is still open, and the
project's decision comments, which say where the direction stands now. The
project is the slow layer over its issues: it is created with its first issue
and closes and reopens with its issues (§Core rule). This skill covers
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
  mapping, a merge moves to Done every issue its PR closes (which ones:
  `references/moments.md` §Caveats learned in the field) — so a new
  workstream issue carries only completion criteria that merge satisfies.
  Work complete only after a merge — a measurement, a shadow comparison, a
  post-deploy check, an alert test — is its own issue: a sibling with a
  `blockedBy` edge on the implementation issue, or where the host's
  promise-unit rule places it, not a sub-issue, since parent-to-child
  auto-complete can close a sub-issue with its parent. An issue whose
  criteria would mix the two is split before it is written. Which post-merge
  steps and acts of the user's become issues, and when, is the host's
  promise-unit rule's.
- **Never hand-write state**: do not set issue status, milestone completion,
  a project health of the session's own judgment (a status update carries
  the prior value, `references/moments.md` §Status update), or live-system
  facts (deploy/image existence) in Linear.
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
    `rules/promise-unit.md`) gives a session — the rule decides which, when
    and by which session; those `references/moments.md` carries (§Close and
    reopen, §Status update) are made as `references/moments.md` says, the rest
    as the rule says; a status update is a dated briefing, not current truth.

## Invocation

`/unfold [moment] [project]` — both arguments optional.

| Moment | Aliases (EN / KO) | Kind |
|---|---|---|
| `decide` | decision, path, 결정, 왜 이 순서 | **write** (one comment) |
| `group` | axes, collapse, regroup, 축 정리, 정렬, 묶기 | **write** (open-set regroup) |

- The close and reopen writes and the status update in
  `references/moments.md` are procedures (§Core rule), not `/unfold` moments.
- No moment argument: infer from the utterance. A direction being chosen is
  `decide`; an accumulated open set being collapsed into axes is `group`.
  Genuinely ambiguous → name the candidates and ask once.
- Korean voice input is expected — match aliases semantically, not literally.
- **Write-intent trigger.** When the accumulated context and the utterance
  show an intent to write to a repository — an edit, a branch, a worktree, a
  spawn — and no chart is open for that unit yet, the unit's chart is read
  before the first write, resolved as §Project resolution says (below). Recognizing that
  intent is the work, so the trigger belongs where the intent forms, not where
  a write executes: this skill states the trigger and delivers it nowhere, and
  a host that wants it to fire unasked binds it on an always-loaded surface of
  its own.
- **When a PR merges, the chart it names is tidied in the same pass.** Closing and reopening a project are
  `references/moments.md` §Close and reopen (§Core rule). Like the
  write-intent trigger, these fire unasked only
  where a host binds them on an always-loaded surface.

## Project resolution

Resolution finds the chart's current owner and writes nothing; never hardcode
project IDs. Which candidate comes first is the host's promise-unit rule's
lookup: a URL or name the work gives — a `[project]` argument is one — before
the issue the branch or pull request names, before the catalog. The reads:

1. A named project: `get_project` (name, ID, URL, or slug).
2. A named issue (like `FD-123`): `get_issue` — its project, or, where it has
   no project and its own description holds the chart, that issue.
3. **Catalog match**: the workspace's projects (`list_projects` with `fields`
   including `name` and `description`, every page, whose descriptions come back cut short, so each plausible one is read whole
   with `get_project`) — for one whose description holds no chart, the issues
   carrying it — and project-less issues carrying a chart
   (`references/moments.md` §Shared names both reads). Match the intent
   against that catalog; one match opens that
   chart, a closed one's included. Only after that lookup finds nothing does
   the session say the unit has no chart yet. Never open a neighbour's chart
   instead.
4. Still ambiguous within the host's lookup order (an open match ahead of a
   closed one is not ambiguous): list the candidates and ask once. The resolved chart is
   reused while the write target and the intent stay the same unit; a switch
   to another repository or another unit re-runs the match, because a chart
   that is open is not thereby the chart this write belongs to.

The chart's owner is as `references/moments.md` §Shared defines it.

**Filing and attaching** (when: the host's promise-unit rule). `decide` and `group`
never create or move an issue. Attaching takes every issue the host's rule
names for the case, one or more: each project-less issue with `save_issue`
(`id`, `project`); an issue already in another project is asked about, never
moved. A new project is created with its first issue, as a structure write,
draft first: `save_project` with `name` (the promise's outcome in a few
words), `addTeams` (the team of the issue the work tracks; where no issue
exists yet, the default team the host's rule names for the workspace, else
ask), `labels` carrying the existing project label for the work's
area (`list_project_labels` with `team`, the issue's team; the case with none
is the host rule's),
`description` carrying the chart where the promise gets its first chart, or,
where an attached issue already carries it, one line naming that issue
(`Chart: <issue identifier>`) while the chart stays there
(`references/moments.md` §Shared) —
`state: "started"`, and `lead` as the host names the promise's lead, or
`"me"` where it names none. A retry
first looks for the project already created (`list_projects` by name): one
whose description holds this chart or names this carrier issue is reused, and
any other found is asked about before another is created. Then the issues: `save_issue` with `id` and
`project` for each existing one, or `team`, `title` and `project` for a new one,
with what §Core rule sets at its creation (a backfill's `state`, a post-merge
sibling's `blockedBy`).

## Tool loading

Linear's MCP tools are deferred in most sessions, and their names carry a
server prefix (`mcp__<server>__<tool>`) that differs by host and by how the
server was added. Before the first call, load by name with a ToolSearch
`select:` query the tools the moment needs, among `list_projects`,
`get_project`, `save_project`, `list_project_labels`, `list_issues`,
`get_issue`, `list_comments`, `list_documents`, `save_comment`, `save_issue`,
`save_document`, `get_status_updates`, `save_status_update`; where the prefix
is not yet known, a keyword search on "linear" shows it. Where a session has more than one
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
| close and reopen | the chart and the project's issues | `references/moments.md` §Close and reopen | a 종료 line or the reopen record the host names, and the project's state |
| status update | prior status updates, issues closed since, the chart's decision lines | `references/moments.md` §Status update | a dated briefing, where the host calls for one |

## Output discipline

- Every write moment, and each write of the close, reopen and status-update
  procedures, drafts first and culls the draft before anything is written.
  Where the adopting host's always-loaded surface grants standing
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
  originals by construction, and that is what they are for; a 종료 line,
  a reopen record and a status update's body are such representations too.
- When the pre-write read reveals stale structure (an edge or runbook
  contradicting reality), surface it as a proposed structure fix — do not
  silently rewrite.

## Additional Resources

- **`references/moments.md`** — the pre-write chart read, the `decide` and
  `group` procedures, the close and reopen writes and the status update, the
  decision, axis and 종료/재개 templates, and the field caveats that bound
  what may be written.
