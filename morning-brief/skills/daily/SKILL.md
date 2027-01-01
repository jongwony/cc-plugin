---
name: daily
description: Runs the morning brief every day from a recurring task in a resident session — a day-kind check that picks the working or rest-day brief, one background brief session a day that makes the brief, the light day session it opens for the user to join by Remote Control and run the day from, a check that wakes the brief session where it stopped short, and the task's renewal. Use when that recurring task or that check fires, when the session holding it starts or resumes, or when the user asks for the morning brief to run every day.
---

# Morning brief, daily

The session that holds the recurring task — the host, a resident session such as aiward where one is installed — runs this skill. The brief itself is made by the `morning-brief` skill in a background session of its own, the brief session, never in the host. That one session answers for the day's brief to its end, which is a day session the user can open: a second session that starts from the saved brief and its page alone, and carries the rest of the day.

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

/-- Where today's `brief::<YYYY-MM-DD>` session stands, read from the fleet and the session's own
    record. Its COMPLETION is the one its initial prompt states. -/
inductive Today
  /-- no such session, running or ended -/
  | none
  /-- short of its COMPLETION and still moving toward it, as its record shows -/
  | working
  /-- short of its COMPLETION and no longer moving toward it, whatever its status reads -/
  | stopped
  /-- it reached its COMPLETION, whatever it does now -/
  | finished

/-- What the host observes now, each by a read: `briefSaved` — `<dir>/<YYYY-MM-DD>.md` exists for
    today; `today` — where today's brief session stands; `beforeCutoff` — the local time is before
    14:00; `dailyTask` — `CronList` shows the recurring task on an every-day cron; `weekdayTask` —
    `CronList` shows it on any other cron, a weekday-only one included. -/
structure Observed where
  briefSaved   : Bool
  today        : Today
  beforeCutoff : Bool
  dailyTask    : Bool
  weekdayTask  : Bool

/-- **Your judgment**: how today stands for the user, by the rules of
    `${CLAUDE_PLUGIN_ROOT}/skills/morning-brief/references/gathering.md` §Day kind. -/
axiom dayKind : Context → DayKind

/-- **Your judgment**: the user is using yesterday's brief session or its day session — it
    runs with a `status` other than `idle`, or the user wrote in it since that brief was saved. -/
axiom previousInUse : Context → Bool

def modeOf : DayKind → Mode
  | .halfDayLeave | .working => .working
  | _                        => .rest

/-- The recurring task's prompt, the same text on creation and on every renewal. -/
def taskPrompt : String :=
  "Invoke the morning-brief:daily skill through the Skill tool and follow it."

/-- The one-shot check's prompt. -/
def checkPrompt : String :=
  "Check today's brief session by the morning-brief:daily skill."

inductive Act
  /-- create the every-day recurring task with this prompt at the task's time, list, and only
      where the list shows it, delete every other recurring task with this prompt -/
  | renew (prompt : String)
  /-- create the every-day recurring task with this prompt; none was present -/
  | recreate (prompt : String)
  /-- delete the task on another cron where the every-day task is already present; create none -/
  | dropObsolete
  /-- retire yesterday's brief session and its day session -/
  | retirePrevious
  /-- leave each of those two the user is using running and name it in the report; retire the
      rest -/
  | keepPrevious
  /-- a brief session for today, in this mode -/
  | spawn (mode : Mode)
  /-- today's brief session goes on from where it stopped -/
  | wake
  /-- a one-shot task, its delay as §Acts states, with this prompt -/
  | scheduleCheck (prompt : String)
  | reportFailure
  /-- name the half-day leave in the report -/
  | noteHalfDay

/-! ── PHASE TRANSITIONS ── -/

def startBrief (c : Context) : List Act :=
  (if dayKind c = .halfDayLeave then [.noteHalfDay] else []) ++
    [if previousInUse c then .keepPrevious else .retirePrevious, .spawn (modeOf (dayKind c)),
     .scheduleCheck checkPrompt]

def carry (c : Context) (o : Observed) : List Act :=
  match o.today with
  | .none     => if o.briefSaved then [] else startBrief c
  | .working  => [.scheduleCheck checkPrompt]
  | .stopped  => [.reportFailure, .wake, .scheduleCheck checkPrompt]
  | .finished => []

/-- The recurring task fires: every day, whatever the day's kind. -/
def fire (c : Context) (o : Observed) : List Act :=
  .renew taskPrompt :: carry c o

/-- The one-shot check fires, or the host's start makes the same check. From the cutoff on, a
    brief still unfinished is reported and the day's checks end. -/
def check (c : Context) (o : Observed) : List Act :=
  if o.beforeCutoff then carry c o
  else match o.today with
    | .none               => if o.briefSaved then [] else [.reportFailure]
    | .working | .stopped => [.reportFailure]
    | .finished           => []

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
  taskActs o ++ check c o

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
- `retirePrevious` / `keepPrevious` — yesterday's `brief::<date>` and `day::<date>` rows in `claude agents --json --all`: each audited and retired as `/stint` lays out, or left running.
- `spawn` — a session in the given mode, spawned as `/stint` lays out for the regular type (load it first), from the host's working directory, without `--worktree`, since it edits no repository: `-n` and `--remote-control` both `brief::<YYYY-MM-DD>`, `--model opus --effort medium`, the host's own permission mode, the brief below as its whole initial prompt.
- `wake` — today's brief session, woken as `/stint` lays out under Resuming: a running one by `SendMessage`, one whose process is gone by a resume. The message is one line: today's brief is not finished; go on from where you stopped to your COMPLETION.
- `scheduleCheck` — a one-shot `CronCreate` 90 minutes from now; where `CronList` already shows one with `checkPrompt` pending, that one stands.
- `reportFailure` — a report to the user that today's brief is unfinished and where it stands; where something stopped it, what, at which step and when, with the error's kind or code, not its text. It holds nothing the brief session read from the user's sources.

## The brief session's initial prompt

The host fills its own address from `ListAgents` (`This session is <name> [<ref>]`), its own full session id from `$CLAUDE_CODE_SESSION_ID` (where that is empty, the parenthetical is left out), today's `<dir>/<YYYY-MM-DD>.md` path, this file's own path (`${CLAUDE_PLUGIN_ROOT}/skills/daily/SKILL.md`), and the spawn's mode as `--rest` or `--working`:

> You were spawned by `<host's name [ref]>` (session id `<host's session id>`). On start, call ListAgents, read the exact `name [ref]` string for that peer, and send it one ACK with that string as `to` in SendMessage. GOAL: make today's morning brief and answer for it to its end. Invoke the skill through the Skill tool (`morning-brief:morning-brief` with the argument `<--rest or --working>`) and follow it fully; keep that mode for the whole run. Once the brief is saved, read §The day session of `<this file's path>` and open today's day session as it says. COMPLETION: the skill's saved brief file for today exists at `<path>`, and today's day session is READY. Then do nothing further. The skill's own boundaries govern the making of the brief; opening the day session comes after it.

## The day session

The session the user spends the day in, a Stint of its own and not a session under the brief session. The brief session opens it once the brief is saved, and it holds none of what the brief session read.

- One a day: where `claude agents --json --all` already lists `day::<YYYY-MM-DD>`, the brief session goes on with that one, woken where it stopped short of its READY as `wake` in this file's §Acts wakes a session, the message naming its READY.
- Spawned as `/stint` lays out for the orchestrator type (load it first), from the brief session's working directory, in its own permission mode: `-n` and `--remote-control` both `day::<YYYY-MM-DD>`, the brief below as its whole initial prompt, with what `/stint` has an orchestrator's brief carry added to it. `bridgeSessionId` in its `sessions/<pid>.json` is non-null, so the user can open it from the app.
- The brief session fills its own address and full session id, today's saved brief file, and the page's address from the `artifact-url` file beside it; where no page carries today's brief, step 2 and the page's link in step 4 are left out, and step 4 gives the saved file's path in the link's place.
- Where `<buttons>` was set for the brief (the `morning-brief` skill's §Settings) and its page went out, the brief session adds this to the end of the brief below, or sends a day session that already runs what it lacks of it, with the path filled in: "Before you give an item of the brief to a session, look for its `morning-brief:item` line in the saved file as it stands then, a refresh's checkpoints included; where it has one, read §The day session of `${CLAUDE_PLUGIN_ROOT}/skills/morning-brief/references/buttons.md` and do as it says. Read what the page declares before and after the edit of (2), and put back what the edit dropped. `<rex address>` there is `rex_address_command` in the `morning-brief` plugin's `options` under `pluginConfigs` in the Claude Code settings, read each time it is needed."

> You were spawned by `<brief session's name [ref]>` (session id `<brief session's id>`). On start, look up that peer in ListAgents and send it one ACK with SendMessage. GOAL: be the session the user runs today from: brief them on today's page, then divide the day's work among sessions. (1) Read today's brief at `<path>`, all but its recent-work block and its `morning-brief:held` lines, which are the next brief's. (2) Tie today's page `<address>` to this session by publishing one edit to it with the artifact tool: this session's full id (`$CLAUDE_CODE_SESSION_ID`) in place of the empty value in `<meta name="day-session" content="">`, which the page holds exactly once. Take the page's version from its state and leave its content unread: the saved brief says the same. Publishing is what ties a page to a session, so that the user's shortcut for the session's latest artifact opens it; reading it does not. Where the edit is refused, go on and say so in (4). (3) Send the user the ready push: one push, at once and at the default priority, a notice and not a handoff, through the `heypippy:heypippy-alert` skill where this session has its tools and the user's own notification route otherwise. It says "brief ready" in the brief's language with the date, its tap opens this session in the Claude app, and it carries no brief content. (4) Reply with a short briefing on the page, in the brief's language: what is owed today, what waits on the user, and the page's link. Where a session waits for the user's answer, first have it running with the whole question in its conversation, as the stint skill lays out, then give its link beside the item; where this cannot be done, name the session and say why. READY: that push was accepted and that reply is written. Tell the brief session so in one line with SendMessage, then wait for the user. What the brief does not say is in the record of the brief session above, by its id: look up the part a question needs, never the whole. This session ends on the user's word, or when the next morning's run retires it unused.
