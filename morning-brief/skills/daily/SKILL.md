---
name: daily
description: Runs the morning brief every day from a recurring task in a resident session — a day-kind check that picks the working or rest-day brief, one background brief session the user can join by Remote Control, a "brief ready" push, and the task's renewal. Use when that recurring task fires, when the session holding it starts or resumes, or when the user asks for the morning brief to run every day.
---

# Morning brief, daily

The session that holds the recurring task — the host, a resident session such as aiward where one is installed — runs this skill. The brief itself is made by the `morning-brief` skill in a background session of its own, the brief session, never in the host.

```lean
/-!
How to read this block. It is core Lean 4 and elaborates as written, and you are the model it is
written for: you read it, and by inference over the context you settle each element it leaves
open. Every `axiom` is one of those judgments — a black box to the contract, yours to make from
the material in front of you; its doc comment says what you judge there, and nothing in this
block decides it for you. Every `def`, `inductive`, and `structure` is fixed by the contract.
The block fixes which acts each moment takes and in what order; how each act is carried out is
the prose below.
-/

namespace MorningBriefDaily

/-! ── TYPES ── -/

noncomputable section

/-- The host's context at the moment: the user's calendars, the fleet, the conversation. -/
axiom Context : Type

inductive DayKind | weekend | holiday | closure | wholeDayLeave | halfDayLeave | working
  deriving DecidableEq -- elab:

/-- The brief a day takes: the full brief, or the rest-day brief of the personal area. -/
inductive Mode | rest | working
  deriving DecidableEq -- elab:

/-- What the host observes now, each by a read: `briefSaved` — `<dir>/<YYYY-MM-DD>.md` exists for
    today; `sessionAlive` — today's `brief::<YYYY-MM-DD>` session is running; `respawned` — two
    `brief::<YYYY-MM-DD>` sessions were already spawned today, running or not, whichever moment
    spawned them; `pushed` — today's ready push went out;
    `beforeCutoff` — the local time is before 14:00; `dailyTask` — `CronList` shows the recurring
    task on an every-day cron; `weekdayTask` — `CronList` shows it on
    any other cron, a weekday-only one included;
    `spawnedMode` — the `--rest` or `--working` flag of today's latest spawn, read at settlement from
    the spawn line the host issued or that session's initial prompt, and `none` where neither can be
    read. -/
structure Observed where
  briefSaved   : Bool
  sessionAlive : Bool
  respawned    : Bool
  pushed       : Bool
  beforeCutoff : Bool
  dailyTask    : Bool
  weekdayTask  : Bool
  spawnedMode  : Option Mode

/-- **Your judgment**: how today stands for the user, by the rules of
    `${CLAUDE_PLUGIN_ROOT}/skills/morning-brief/references/gathering.md` §Day kind. -/
axiom dayKind : Context → DayKind

/-- **Your judgment**: the user is using yesterday's brief session — its state is not idle, or the
    user wrote in it since its brief was saved. -/
axiom previousInUse : Context → Bool

def modeOf : DayKind → Mode
  | .halfDayLeave | .working => .working
  | _                        => .rest

/-- The recurring task's prompt, the same text on creation and on every renewal. -/
def taskPrompt : String :=
  "Invoke the morning-brief:daily skill through the Skill tool and follow it."

/-- The one-shot deadline's prompt. -/
def deadlinePrompt : String :=
  "Settle today's brief session by the morning-brief:daily skill."

inductive Act
  /-- create the every-day recurring task with this prompt at the task's time, list, and only
      where the list shows it, delete every other recurring task with this prompt -/
  | renew (prompt : String)
  /-- create the every-day recurring task with this prompt; none was present -/
  | recreate (prompt : String)
  /-- delete the task on another cron where the every-day task is already present; create none -/
  | dropObsolete
  | retirePrevious
  /-- leave yesterday's brief session running and name it in the report -/
  | keepPrevious
  /-- a brief session for today, in this mode -/
  | spawn (mode : Mode)
  /-- a one-shot task, its delay as §Acts states, with this prompt -/
  | scheduleDeadline (prompt : String)
  | pushReady
  /-- report the operational failure: what failed and when, no content of the brief session's
      reads -/
  | reportFailure
  /-- name the half-day leave in the report -/
  | noteHalfDay

/-! ── PHASE TRANSITIONS ── -/

def startBrief (c : Context) : List Act :=
  (if dayKind c = .halfDayLeave then [.noteHalfDay] else []) ++
    [if previousInUse c then .keepPrevious else .retirePrevious, .spawn (modeOf (dayKind c)),
     .scheduleDeadline deadlinePrompt]

/-- The recurring task fires: every day, whatever the day's kind. -/
def fire (c : Context) (o : Observed) : List Act :=
  .renew taskPrompt ::
    (if !o.briefSaved && !o.sessionAlive && !o.respawned then startBrief c else [])

/-- The brief session replies with its completion line, dies, or the deadline fires. A saved brief
    of either mode takes the ready push once; a failed one is respawned once, in the mode it was
    spawned in, and only where that mode can be read. -/
def settle (o : Observed) : List Act :=
  if o.briefSaved then (if o.pushed then [] else [.pushReady])
  else match o.spawnedMode with
    | none   => [.reportFailure]
    | some m => .reportFailure ::
        (if o.respawned then [] else [.spawn m, .scheduleDeadline deadlinePrompt])

/-- What the host does about the recurring task on start: restore it, move a task on another cron
    to every day, or drop the one an interrupted move left beside the every-day task. -/
def taskActs (o : Observed) : List Act :=
  match o.dailyTask, o.weekdayTask with
  | false, false => [.recreate taskPrompt]
  | false, true  => [.renew taskPrompt]
  | true,  true  => [.dropObsolete]
  | true,  false => []

/-- The host starts or resumes. -/
def hostStart (c : Context) (o : Observed) : List Act :=
  taskActs o ++
    (if o.beforeCutoff && !o.briefSaved && !o.sessionAlive && !o.respawned then startBrief c
     else [])

end

end MorningBriefDaily
```

## Settings

- `<dir>`: `${user_config.output_dir}` where the host substituted a non-empty value for it; otherwise `${CLAUDE_PLUGIN_DATA}` — the directory the `morning-brief` skill saves to.

## The recurring task

- Created when the user asks for the daily brief: every day, at the one time the user named. A daily recurring task can start up to 30 minutes after its cron minute; choose the minute so the next-run time `CronCreate` prints falls near that time, and report the printed time.
- Its prompt is `taskPrompt`, exactly.
- It lives only in the host. The renewal on every fire keeps it clear of the 7-day expiry of recurring tasks; on start, `hostStart` handles it as `taskActs` states.

## Acts

- `renew` — `CronCreate` the every-day cron at the task's time with the prompt, then `CronList`; only where it shows the new every-day task, `CronDelete` every other recurring task whose prompt is `taskPrompt` (the task that fired, a weekday-only task, a duplicate an interrupted renewal left), and otherwise report the failure and delete nothing.
- `recreate` — `CronCreate` it as under The recurring task, then `CronList`.
- `dropObsolete` — `CronDelete` the task on another cron, then `CronList`.
- `retirePrevious` / `keepPrevious` — yesterday's `brief::<date>` row in `claude agents --json --all`: audit and retire it as `/stint` lays out, or leave it running.
- `spawn` — a session in the given mode, spawned as `/stint` lays out for the regular type (load it first), from the host's working directory: `-n` and `--remote-control` both `brief::<YYYY-MM-DD>`, `--model opus --effort medium`, the host's own permission mode, the brief below as its whole initial prompt. `bridgeSessionId` in its `sessions/<pid>.json` is non-null, so the user can open it from the app.
- `scheduleDeadline` — a one-shot `CronCreate` 90 minutes after the spawn.
- `pushReady` — one push through the host's notification route (the `ntfy-checkpoint` skill where installed): "brief ready" in the brief's language with the date, its tap opening the brief session in the Claude app; no brief content. The host settles one event at a time and reads `pushed` again just before it pushes.
- `reportFailure` — a report to the user of the operational failure: which step failed, when, and the error's kind or code, not its text; nothing the brief session read from the user's sources.

## The brief session's initial prompt

The host fills its own address from `ListAgents` (`This session is <name> [<ref>]`), its own full session id from `$CLAUDE_CODE_SESSION_ID` (where that is empty, the parenthetical is left out), today's `<dir>/<YYYY-MM-DD>.md` path, and the spawn's mode as `--rest` or `--working`:

> You were spawned by `<host's name [ref]>` (session id `<host's session id>`). On start, call ListAgents, read the exact `name [ref]` string for that peer, and send it one ACK with that string as `to` in SendMessage. GOAL: make today's morning brief. Invoke the skill through the Skill tool (`morning-brief:morning-brief` with the argument `<--rest or --working>`) and follow it fully; keep that mode for the whole run. COMPLETION: the skill's saved brief file for today exists at `<path>`; send the spawning peer one line with that file's path, the page link, the page failure, or that no page was made, and how long the run took. Then stay open: the user will join this session by Remote Control to talk through today's brief; until the user writes, do nothing further. The skill's own boundaries govern the run.
