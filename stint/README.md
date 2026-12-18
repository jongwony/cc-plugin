# stint

A **Stint** carries a bounded delegation whose work needs a session of its own, or one you
explicitly ask for. This plugin decides **whether work belongs in such a session at all** and **what
wakes it**, then writes the brief. It implements no monitoring of its own — every wake
mechanism it routes to already exists.

It replaces `remote-tmux` (the `/remote-spawn` skill) and absorbs what survived of
`claude-plus`, whose CLI wrapper is gone: a run whose result the caller must collect is a
prompt you write and run yourself, not a mode of this plugin.

## The one question

When you ask for a Stint, you get one, and the question below is not asked. Otherwise it
decides whether the work needs a session of its own:

> Can the calling session discharge its responsibility **without receiving the completed
> work**?

**Yes → a Stint or a routine**, which is what this plugin is for. Output and verification land
at the brief's durable destination; nobody in particular must receive them, and the creator is
not a required recipient.

**No → it stays where it is.** A result this session must collect and check is a native
subagent when it belongs in the same context, and otherwise a prompt run against a CLI.
`skills/stint/references/prompting.md` carries what such a prompt owes and what establishes
that it succeeded. A consult is one of these.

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

## Three types of Stint

What you hand over decides the type, and the type decides how the session is started and what its
brief has to say.

- **Regular** does a piece of work. Most Stints are this one, including a Stint that opens a pull
  request and sees it through to its merge.
- **Monitor** watches something and reports on it, and changes nothing. It keeps its place in a
  scratch file and picks the watch up from there after a compaction.
- **Orchestrator** divides work among other sessions and passes messages between them. It does none
  of that work itself, stays on the repository's main branch, and ends only when you say so.

The type also sets auto-compaction when the session starts, and your own setting does not change it.

| Type | Auto-compaction | Window |
|---|---|---|
| Regular | off | — |
| Monitor | on | 400k tokens |
| Orchestrator | on | 800k tokens |

The session compacts by itself a little before its context reaches the window. A session left idle for
about an hour can compact earlier, from 200k.

Work that also needs watching can be split. One Stint implements and opens the pull request, and a
monitor watches the pull request and messages that Stint when a review comment arrives or a check
fails.

A monitor is named `stint::monitor-<topic>` and an orchestrator `stint::orchestrator-<topic>`, so
the type shows in the session list. A regular Stint is `stint::<topic>`.

## Every brief names an observable completion condition

The condition is an event someone else can check: a pull request closing, a job exiting, a
file appearing at a named path, a check turning green. A completion condition only a person
can judge is the one to refuse and rewrite, because work with no checkable end is work whose
record never closes.

The same holds at the other end. A routine fired on a schedule outlives the work it carries,
and it cannot retire itself — `RemoteTrigger` is disabled inside every session a routine
fires. So whoever creates a recurrence names the person who will end it and hands them the
trigger id.

## The Codex boundary

What divides the boundary is tool versus shell. The tools belong to Claude Code alone:
`ListAgents`, `SendMessage`, and `RemoteTrigger`. Everything reached by a CLI command — the
spawn line, `--remote-control`, `claude agents --json`, `logs`, `attach`, `stop`, `rm`,
`claude -p --cloud`, and reading the session registry — is shell, and Codex reaches all of it.

That puts the three wake mechanisms on two sides. A session that drives its own rounds needs
only a session to run, and the background spawn line starts one from any shell, so Codex
reaches the self-round wake. `claude --cloud` does not serve here: creating a cloud session
with it requires an interactive terminal, and from a shell it only sends a message to a
session that already exists. The event and clock wakes are created by `RemoteTrigger`,
and no CLI subcommand creates a routine, a schedule, or a webhook — so from Codex those route
through a Claude session holding the tool, rather than through a CLI equivalent that does not
exist.

So a Codex-driven launch is fire-and-forget: the handshake clause leaves the brief, because the
creator is not an addressable peer, and a check on the launch stands in its place:
`claude agents --json` shows the spawned job's row. App reachability survives either way, since `--remote-control` is a CLI flag
rather than a tool.

From Codex, a Claude session is reached through the CLI — a `--bg` spawn for new work,
`claude --resume <sessionId> --bg -- "<msg>"` for a session that has stopped — so Codex has no
reason to open a session's messaging socket; that socket belongs to the `SendMessage` tool.
Reaching into a session that is still running is not built on: that path is guarded against injection and still moving, while the `--bg` spawn and `--resume` are the slow layer.

## Who spawned whom: the band

Every Claude Code session with this plugin shows one line above the prompt: the session's Stint
parent and its Stint children. It starts collapsed —

```
stint ⌥s ▸ ↑ parent roo-412-review-loop · ↓ children 3 (실행 2)
```

— and expands to a one-level tree: the parent, this session, and each child with its status
(`●` busy, shell or waiting, `◐` idle, `○` stopped and dimmed). This session's row carries the
name its registry row gives (`이 세션` without one), followed by `(main)` where no Stint edge
makes it a child and its name does not start with `stint::`. A Stint named off that convention
reads as main until its edge is recorded.
A session with no Stint relation still shows the line, with `0` for each side.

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

Only local Claude `--bg` Stints spawned through this skill are recorded. A Stint spawned before
stint 2.2.0, or by Codex, has no record of its own parent — nothing is backfilled — while the
Stints it spawns once updated are recorded.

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

A spawn is confirmed when the row `claude agents --json` holds under the returned jobId is
live and carries the expected name, and the worker's ACK arrives from that row's socket. A
created session is not a confirmed one, and an ACK is not the work coming back.
