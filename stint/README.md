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

**Yes → a Stint or a monitor**, which is what this plugin is for. Output and verification land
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

The ordering matters. Where an event source exists, use it; reach for the clock only when
nothing emits an event for the thing being watched. A recurrence is **one** routine with a
schedule — not a series of single-moment routines standing in for an interval, which is how
a hand-rolled poller accumulates.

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

From Codex, a Claude session is reached through the CLI — a `--bg` spawn for new work (`claude stop` once it is done covers what `claude -p` would),
`claude --resume <sessionId> -- "<msg>"` for a session that has stopped — so Codex has no
reason to open a session's messaging socket; that socket belongs to the `SendMessage` tool.
Reaching into a session that is still running is not built on: that path is guarded against injection and still moving, while the `--bg` spawn and `--resume` are the slow layer.

## Who spawned whom: the band

Every Claude Code session with this plugin shows one line above the prompt: the session's Stint
parent and its Stint children. It starts collapsed —

```
stint ▸ ↑ parent roo-412-review-loop · ↓ children 3 (실행 2)   [펼치기 ⌥s]
```

— and expands to a one-level tree: the parent, this session, and each child with its status
(`●` busy, shell or waiting, `◐` idle, `○` stopped and dimmed). A session with no Stint
relation still shows the line, with `없음` and `0`.

**Keys**: `⌥s` (meta+s; on macOS the Option key must send meta, e.g. Ghostty's
`macos-option-as-alt`) folds and unfolds it from the prompt while nothing else binds that key.
After `ctrl+x tab` focuses the band, `s` presses the same toggle. `ctrl+x ctrl+a` is the engine's
own key that collapses the whole band. The label names `⌥s` on the terminal only, and only where
the line still fits whole.

The harness records no parent/child relation between Claude sessions, so the skill records it.
Once a spawn's handshake completes, it runs `scripts/record-lineage.sh <child-sessionId>
<child-name>`, which writes one file per edge:

```
$HOME/.claude/stint/lineage/<parent-sessionId>__<child-sessionId>.json
{"parent": "…", "child": "…", "name": "stint::…", "recordedAt": "2026-12-01T09:00:00Z",
 "parentJobDir": "/Users/…/.claude/jobs/<first 8 of parent>" | null,
 "childJobDir": "/Users/…/.claude-alt/jobs/<first 8 of child>" | null}
```

Each `…JobDir` is that session's background-job directory, the first found under
`$CLAUDE_CONFIG_DIR` or any `$HOME/.claude*`; `null` where the session has none (an interactive
session).

The path is fixed under `$HOME/.claude`, not `$CLAUDE_CONFIG_DIR`, so sessions on every account
share one set of records. The band rereads them at session start, every 30 seconds and after
each turn, and takes each session's status and name from the session registry
(`$CLAUDE_CONFIG_DIR/sessions/*.json`, or `$HOME/.claude/sessions/*.json` where it is unset;
another account's `sessions/` is a link to it). A directory that cannot be read leaves the last
view standing.

**The band shows what the fleet shows.** A parent or child is drawn while it has a live
registry row, or, without one, while its recorded job directory exists — a stopped Stint that
`claude agents --all` still lists, drawn as stopped (a child under the name its edge recorded, a
parent under the first eight characters of its session id). Otherwise it is neither drawn nor
counted. `claude rm` removes the job directory, whether from a session or from the fleet view;
on its next refresh the band then deletes that child's edge file. An edge written before the
job-directory fields existed, or one whose `childJobDir` is `null`, is never deleted; an end with
no recorded job directory is drawn only while its registry row is live.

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
