# stint

A **Stint** is one line of work you hand over, with an end of its own. One session answers for it.
Small work it does alone; when the work divides, it launches sessions under it, and those are the
Stint's sessions rather than Stints of their own. You steer the work through the session that answers
for it, and can still step into any session under it.

- **New work is a new Stint.** When you hand over work with an end of its own from inside a Stint, that
  is another Stint, and the two stay linked as parent and child.
- **The Stint outlasts its session.** When the work moves to another session, for example because one
  account reached its usage limit, it is still the same Stint.
- **A session that only opens several works is not a Stint.** Each work it opens is one.

How one line of work runs:

```mermaid
flowchart LR
  you["You"] -->|"hand over work"| stint["stint::heypippy-launch<br/>answers for the work"]
  stint -->|"a part of its work"| part["heypippy-launch::review-pr-37<br/>a session under it"]
  part -->|"result"| stint
  stint -.->|"new work"| child["stint::heypippy-billing<br/>a new Stint, linked as its child"]
```

This plugin decides **whether work belongs in a session of its own at all** and **what
wakes it**, then writes the brief. It implements no monitoring of its own — every wake
mechanism it routes to already exists.

It replaces `remote-tmux` (the `/remote-spawn` skill) and absorbs what survived of
`claude-plus`, whose CLI wrapper is gone: a prompt run against a CLI is one you write and run
yourself, not a mode of this plugin.

## The one question

When you ask for a Stint, you get one, and the question below is not asked. Ask for one inside a Stint
for a part of its work, and you get a session under it. Otherwise the question decides whether the work
needs a session of its own:

> Can the calling session discharge its responsibility **without receiving the completed
> work**?

**Yes → a Stint or a routine**, which is what this plugin is for. Output and verification land
at the brief's durable destination; nobody in particular must receive them, and the creator is
not a required recipient.

**No → the work stays where it is**, and the calling session collects and checks the result of
each part it hands out. The first of these that fits takes the part:

1. **A session under the calling one**, when the part runs beside it over turns of its own, needs a
   branch of its own, or is one you may want to step into. It sends its result back when it is done.
2. **A native subagent**, when the part belongs in the same context.
3. **A prompt run against a CLI**, otherwise. `skills/stint/references/prompting.md` carries what such
   a prompt owes and what establishes that it succeeded. A consult is one of these.

Waiting is a consequence, not the definition. A Stint's creator does wait — for one launch
acknowledgement that confirms the worker's identity. That acknowledgement is not the work
coming back, so the work is still independent.

## Three ways a session wakes up

Independent work needs something to start it. Exactly one of these:

```
  an external event  ──▶  RemoteTrigger: a webhook trigger attached to a routine
  a time or interval ──▶  a routine's cron expression, or a single future moment
  its own rounds     ──▶  a Stint that drives itself to its completion condition
```

The ordering matters. Where an event source exists and a routine can carry the work, use it;
reach for the clock only when nothing emits an event for the thing being watched. A recurrence is
**one** routine with a schedule — not a series of single-moment routines standing in for an interval, which is how
a hand-rolled poller accumulates. A watch takes its own rounds when only this machine has what it
reads or the way to deliver its report, such as a message to another session here.

## Four types of Stint

What you hand over decides the type, and the type decides how the session is started and what its
brief has to say.

- **Regular** does a piece of work and divides it when that helps. Most Stints are this one, including
  a Stint that opens a pull request and sees it through to its merge.
- **Monitor** watches something and reports on it, and changes nothing. It keeps its place in a
  scratch file and picks the watch up from there after a compaction.
- **Orchestrator** is for work you know from the start is all division. It divides the work among other
  sessions and passes messages between them. It keeps the work as a graph of what waits on what and
  gives no expected finish time; ask how long something takes, and it answers from durations it has
  measured. It does none of that work itself and stays on the repository's main branch. If you gave it
  an end, it reports to you when it gets there and then asks to be retired; if not, it ends only when
  you say so.
- **Review loop** drives one `/review-loop` over a change and reports the result to the session that
  launched it. The review runs apart from the session whose change it reviews.

The type also settles auto-compaction. A regular Stint follows your own setting. For the other three,
the type fixes it when the session starts, and your setting does not change it.

| Type | Auto-compaction | Window |
|---|---|---|
| Regular | your setting | your setting |
| Monitor | on | 400k tokens |
| Orchestrator | on | 800k tokens |
| Review loop | on | 600k tokens |

Your output style goes only to an orchestrator and to a Stint you say you will talk with. Every other Stint starts
in the default style, which leaves the style's text out of each of its calls. If you join one of those later, it
keeps answering in the default style. By Claude Code's documentation, `/config` and `/output-style` do not change
that there, because the flag the session was started with outranks the setting they write. To get your style, ask
for a copy of that session, which can start without the flag.

With auto-compaction on, the session compacts by itself a little before its context reaches the window,
and one left idle for about an hour can compact once it holds 200k.

Work that also needs watching can be split. The Stint implements and opens the pull request, and a
monitor under it watches the pull request and messages it when a review comment arrives or a check
fails.

The name shows what a session is in the session list:

| Session | Name |
|---|---|
| Regular or review-loop Stint | `stint::<topic>` |
| Monitor | `stint::monitor-<topic>` |
| Orchestrator | `stint::orchestrator-<topic>` |
| Session under another | `<topic>::<part>` |
| Monitor under another | `<topic>::monitor-<part>` |

## Every brief names an observable completion condition

The condition is an event someone else can check: a pull request closing, a job exiting, a
file appearing at a named path, a check turning green. A completion condition only a person
can judge is the one to refuse and rewrite, because work with no checkable end is work whose
record never closes. Only an orchestrator you gave no end goes without one.

The same holds at the other end. A routine fired on a schedule outlives the work it carries,
and it cannot retire itself — `RemoteTrigger` is disabled inside every session a routine
fires. So whoever creates a recurrence names the person who will end it and hands them the
trigger id.

## The Codex boundary

What divides the boundary is tool versus shell. The tools belong to Claude Code alone:
`ListAgents`, `SendMessage`, and `RemoteTrigger`. Everything reached by a CLI command — the
spawn line, `--remote-control`, `claude agents --json`, `logs`, `attach`, `respawn`, `stop`, `rm`,
`claude -p --cloud`, and reading the session registry — is shell, and Codex reaches all of it.

That puts the three wake mechanisms on two sides. A session that drives its own rounds needs
only a session to run, and the background spawn line starts one from any shell, so Codex
reaches the self-round wake. `claude --cloud` does not serve here: creating a cloud session
with it requires an interactive terminal, and from a shell it only sends a message to a
session that already exists. The event and clock wakes are created by `RemoteTrigger`,
and no CLI subcommand creates a routine, a schedule, or a webhook — so from Codex those route
through a Claude session holding the tool, rather than through a CLI equivalent that does not
exist.

A Codex session that a Claude session creates on Codex's daemon to work over several turns gets a
two-way channel with aiward, the resident session, in its first prompt. It reports with
`aiward-send`, and aiward answers with `codex queue`, which opens a new turn in it. From about a
minute after its last turn, a new turn runs with the sandbox of your own Codex settings, not the
one the session was started with, so work that must keep a narrower sandbox gets no channel. A
one-shot run whose caller collects the result answers that caller and gets none either.

A Codex creator checks the live job in `claude agents --json` to confirm launch.
For a reply, the sender includes a return address in the brief. The
[cross-runtime reference](skills/stint/references/codex.md) covers both directions
and distinguishes a delivery receipt from the eventual result.
`--remote-control` still provides app access.

## Who spawned whom: the band

Every Claude Code session with this plugin shows one line above the prompt: the session that
launched this one and the sessions this one launched. It starts collapsed —

```
stint ⌥s ▸ ↑ parent roo-412-review-loop · ↓ children 3 (실행 2)
```

— and expands to a one-level tree: the parent, this session, and each child with its status
(`●` busy, shell or waiting, `◐` idle, `○` stopped and dimmed). This session's row carries the
name its registry row gives (`이 세션` without one), followed by `(main)` where no recorded edge
makes it a child and its name does not start with `stint::`. A session under another
reads as main until its edge is recorded.
A session with no such relation still shows the line, with `0` for each side.

**Keys**: the line opens with its toggle, `stint ⌥s ▸` (`stint ⌥s ▾` expanded); pressing it
folds and unfolds the band. `⌥s` (meta+s; on macOS the terminal must send
meta for the Option key) does the same from the prompt while the band is shown and
nothing else binds that key; the toggle names it on the terminal only, and reads `stint ▸`
elsewhere. `ctrl+x ctrl+a` is the engine's own key that collapses the whole band; while it is
collapsed, or a survey holds the band, `⌥s` goes on as a plain key.

The harness records no parent/child relation between Claude sessions, so the skill records it.
Once a spawn's handshake completes, it runs `scripts/record-lineage.sh <child-sessionId>
<child-name> <child-jobId> <child-config-dir>` — the jobId row's `sessionId`, `name` and `id`,
and the absolute configuration directory the spawn ran under — which writes one file per edge:

```
$HOME/.claude/stint/lineage/<parent-sessionId>__<child-sessionId>.json
{"parent": "…", "child": "…", "name": "stint::…", "recordedAt": "2026-12-01T09:00:00Z",
 "parentJobDir": "<$CLAUDE_JOB_DIR>" | null,
 "childJobDir": "<child-config-dir>/jobs/<child-jobId>"}
```

The script writes the edge only when `<child-config-dir>/jobs/<child-jobId>/state.json` names
the child's session id; otherwise it exits 1 and writes nothing. `parentJobDir` is
`$CLAUDE_JOB_DIR`, which a background job sets, when its `state.json` names the spawning session;
`null` for an interactive parent. Both are recorded with the configuration directory resolved to
its physical path.

The path is fixed under `$HOME/.claude`, not `$CLAUDE_CONFIG_DIR`, so sessions on every account
share one set of records. The band rereads them at session start, every 30 seconds and after
each turn, and takes each session's status and name from the session registry
(`$CLAUDE_CONFIG_DIR/sessions/*.json`, or `$HOME/.claude/sessions/*.json` where it is unset;
another account's `sessions/` is a link to it). A directory that cannot be read leaves the last
view standing.

**The band shows what the fleet shows.** `claude agents --all` lists exactly the job
directories holding a `state.json`. A parent or child is drawn while it has a live registry
row, or, without one, while its recorded job directory's `state.json` names it — a stopped Stint
the fleet still lists, drawn as stopped under the name that `state.json` gives it, as the fleet
lists it (a `/rename` lands there); where it gives none, a child under the name its edge
recorded and a parent under the first eight characters of its session id. Otherwise it is neither drawn nor counted.
An edge written before the job-directory fields existed is looked up in this account's
`jobs/<first 8 of the id>` for display only.

**A removed child's edge is deleted.** `claude rm` removes the job's `state.json`, whether run
from a session or from the fleet view. A band deletes an edge file when its child has no
registry row, the edge records `childJobDir`, the `jobs/` directory holding it stands, and that
job's `state.json` is missing — and only if the file still has the version the band read. Every
running band checks every edge whose child has no registry row, not only its own, so a child
removed after its parent ended is cleaned by the next session that refreshes. An edge without
`childJobDir` (written by stint 2.2.x and earlier) is never deleted.

`/clear` gives the session a new id, so its relations do not follow it past a `/clear`.

Only local Claude `--bg` sessions spawned through this skill are recorded. A session spawned before
stint 2.2.0, or by Codex, has no record of its own parent — nothing is backfilled — while the
sessions it spawns once updated are recorded.

**Prerequisites**: `bash` and `python3` (the writer), and a Claude Code build with function
hooks for the band; a build without them ignores `hooks/hooks.json`'s `modules`.

## Pieces

```
stint/
├── .claude-plugin/plugin.json          Claude Code manifest
├── .codex-plugin/plugin.json           Codex manifest
├── README.md                           this file
├── hooks/
│   ├── hooks.json                      loads the band module
│   ├── lineage-band.tsx                the band above the prompt
│   └── lineage.ts                      reading edge and registry files into the tree
├── scripts/record-lineage.sh           writes one parent → child edge
├── tests/lineage-band.test.tsx         `claude plugin test stint`
├── types/index.d.ts                    the band's state contract
└── skills/stint/
    ├── SKILL.md                        the operative surface
    └── references/
        ├── codex.md                    what changes when Codex is on either end
        ├── harness.md                  what the harness was observed to do, and on what evidence
        └── prompting.md                a prompt whose result the caller collects
```

## Checking it works

```bash
# the CLI surfaces the skill depends on
claude agents --json
command -v claude
```

Match the returned job ID and expected name to a live row. A Claude peer creator
also verifies the worker's ACK against that row's socket. For a Codex creator
the live row confirms launch. Check the result at the brief's destination and
any requested reply in the originating thread.
