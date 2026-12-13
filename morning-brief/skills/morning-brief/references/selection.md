# Selection

Read at steps 0 and 2–5 of the procedure, and by the `morning-brief:refresh-brief` skill.

## Verified

A candidate is verified when this run has read its source record to its most recent activity.

- A fact is used as fact only from the record that owns it. Who a record names — asker, owner, counterpart — is such a fact. Who decides a schedule is such a fact, from the record that names that role; the schedule's owning record is their latest statement. Where none names one, the conflicting statements are shown with authors and times, and neither is written as fact.
- Any other carrier — a relay, a transcript, a summary, someone's mention — points there; a stopped autonomous run's record is its session — its transcript's last records and its state in `claude agents` and `sessions/<pid>.json`. What it carries keeps that attribution, with its time, wherever it is written, titles included.
- The owning record is reached through records. Where no route reaches it, a condition only a carrier speaks to holds at the carrier's standing: the item stands in its section, marked unverified at its owner. Unreached is for a condition no record speaks to.

## To-do

A to-do is listed only while all three hold at its source's current state:

1. **Open.** The action is not yet done, resolved or answered — by the user or by anyone, in this record or in an adjacent tool. Completion is the thing delivered, decided or handed over; an acknowledgement, a reaction or a promise is not. Where part is discharged, only the part still owed remains.
2. **The user's.** They were asked, or they committed, or a record names them for the act, which needs no ask. A record naming a group — more than one possible actor — or their authorship only infers it; a role, repository or channel the record shows only the user holds is the user. The user's own record of a commitment is a commitment. An occasion makes a to-do only where the record shows what the user owes to it; attending is not owing.
3. **Owed today.** A record shows another's work held on the act now — said by them, or set in that work's own state, queued behind it or marked blocked by it — or a loss that falls today. Instances, not its full extent: a deadline today, at the working day's end where it has no hour; a fresh ask to the user by name since their last act on the item; a date the user gave someone else, which is that person's deadline and stays owed each day until delivered or re-dated; a later step owed today that stalls on it; an autonomous run — a session another session spawned, or a scheduled job — whose record shows its unfinished work stopped on the user's act. A date the user set only for themselves, once past, is a fact and not today's, and a gate nobody has reached yet is structural. A relative date resolves against its record's timestamp.

Every candidate that could be the user's open act, a promise item excepted (§Promise items), gets an independent check, whatever its provisional verdict, a candidate whose verdict §Rest day makes final excepted: a fresh-context subagent tests each condition both ways. Candidates that one record read settles share a check, and the steps of one chain are settled together. The checks run in parallel, and none is skipped to save time.

- **Hand-off**: the three conditions and the read-to-latest-activity criterion; who the user is; the current time; the candidate with its source, its history and any mark the user left on it; the chain it belongs to; and the Return below, with the session-id rule of `gathering.md` §Candidates.
- **Return**: for each condition, held, failed or unreached, with the link of the record read — for a Claude Code session, its reference as `gathering.md` §Candidates records it — and that record's latest-activity time; and the action confirmed.
- A return counts only as far as it shows a record read to its latest activity.
- All three held: a to-do, listed as the action confirmed. A step owed today because a later one is stands only as far as that later one stands.
- Open and the user's, not owed today: push forward where what a later request to this assistant could produce would change what the user can do before the item's next dated point, or today where it has none; otherwise open, not today.
- Open or the user's failed: dropped, with its reason. An action dropped because the user's part is only inferred stays visible as an estimate on its news.
- A condition unreached: checked once more, then named in the closing with its provisional verdict, its source link and the missing condition.

## Promise items

Where the user's instructions keep promises as tracker projects (`gathering.md` §What the brief needs established), whatever those instructions send to push forward from a promise goes to push forward by that rule, not by §To-do's judgment; that is a promise item, and any other item of a promise project, except one left unplaced for an unreached condition, is an ordinary candidate. An item, the two kinds below included, is a promise item only where it is the user's — its promise is: the user leads its project, or the project has no lead and its issues name the user, as assignee or creator, a reading marked as an estimate (§Statement and estimate) where they name more than one person — or, for an item other than those two kinds, its own record names the user for it. Where the instructions condition an item on no session working it, a session holds it where a per-process session record (the `morning-brief` skill's §Boundaries) exists for it, so its process is running, whatever state it is listed in, and its branch, worktree or title carries the issue's identifier, case ignored, not preceded or followed by an ASCII letter or digit; a stopped or finished session, or one found only in transcripts, holds nothing, and the issue's status does not decide it — the run's reading, marked as an estimate.

Two more kinds go to push forward as promise items, in an area this section applies to, whatever the instructions send:

1. **A closable project** — a project gathered for its promise, in a status other than completed or canceled, that keeps its chart in its description, has held at least one issue and holds no open issue. Framed as the close as its next step, made by whoever the area's instructions assign it to. Where the area's instructions hold its closing scope open for a decision not yet made, none within the scope held open.
2. **A closed project still holding an issue** — a project gathered for its promise, in a completed or canceled status, found holding an open issue. Framed as the user's review of that close, with the issue: the close may have been the user's own act.

Where the user's instructions make the brief the way into an area's promise projects, one more kind goes to that area's push forward as a promise item: **a promise project's line**, for each project gathered for its promise whose promise is the user's and whose status is other than completed or canceled. The line quotes the TL;DR its latest status update opens with, or that update's first sentence where it opens with none, attributed to the update with its time; it links the project's overview page. Framed as where the promise stands. The area's other push-forward items of that project directly follow its line.

An item with a condition unreached — session records the host does not offer — is not placed; the closing names it with the missing condition.

## Waits

What waits on what among the open work the brief places, so the reader sees how much each of their acts frees. The section restates; it places no item, and no row makes a to-do. Its reads are the run's own, and its counts stand as of the brief's as-of time.

- **An act** is an open act of the user's that a later request to this assistant cannot discharge — a go-ahead, a decision, an answer to a stopped run, or something done under the user's own sign-in, device or presence — that is an item the brief places, in any section, or sits inside one (an act issue or a question a promise line names, §Promise items), and on which at least one open step waits. An act found waited on that the brief does not place is recorded as a candidate (`gathering.md` §Candidates), checked as §To-do states and placed by its verdict, the opening re-read for it, before the section is drawn.
- **A step** is open work a later request to this assistant, or another person, could carry: an issue, a deploy, a verification, or a stopped autonomous run's unfinished work. An issue and the merge or run that carries it are one step; a run is named by that issue where its title or branch carries the issue's identifier, and otherwise as `SKILL.md` §Boundaries lets a session appear. Retiring a session is not a step.
- **A wait** counts only where a record this run read states it: a tracker edge that makes one issue wait on another, the waiting work's own record or its owner's statement marking it blocked by or queued behind the act or step, the act's own record naming the steps it gates, or a stopped run whose record shows it stopped on the user's act. A wait on closed work does not count. A step waits on an act through any chain of counted waits; a step only part of which waits counts as waiting, with the part that can go now named in its row's note. In `rest` mode, a wait or step outside §Rest day's scope is not counted.
- A relation only this run reads is not counted; where it would change the user's next act, it is written as an estimate (§Statement and estimate) beside its act's row, or in one line after the rows where that act has none.
- **A row** is one act, with the steps waiting on it split in two: those no other open act of the user's holds, so that once this act lands only steps stand before them, and those that also wait on another of the user's acts, each named with the acts it also waits on. It carries its waiting steps in wait order, the act's area where the brief has area parts, and the act's source link. A step counted in the first part of one row counts there only.
- **Rows** are ordered by the size of the first part, then of the second, then in the brief's own order. That order states counts; the user's first act stays the opening's judgment (§Shape), and no row is worded as an instruction. An opening line or an item that says how much an act frees, or that nothing waits on it, agrees with these counts; where they disagree, that line or item is written to the counts the record supports.
- **Ready now** follows the rows: each step that a row's waiting step waits on through a chain of counted waits, or that an item placed in To-dos or Push forward names, that waits on no open act or step, counted or not (a wait outside §Rest day's scope and a relation only this run reads included), that a later request to this assistant could take today, and that no live session holds (§Promise items' session-hold test), named by its item where it sits inside one and otherwise as a step is named above, with the steps it leads to.
- In the saved brief, the section sits between `<!-- morning-brief:waits -->` and `<!-- /morning-brief:waits -->`.

## Rest day

In `rest` mode (`SKILL.md` §Settings) the brief is the personal area's whole brief. No item of another area is placed anywhere.

- Every candidate of another area takes the verdict rest day — not placed, before its check and before every placement rule of §Promise items, and takes no check.
- A source is personal only where the user's instructions place it in `<personal area>`, by account, calendar, project or record rule. A record that a rule places in another area takes the final verdict above silently; a calendar so placed shows its occasions only where the preview below takes them. A record from a source the instructions place in no area is withheld, candidate or occasion alike: a candidate takes the final verdict above with its area recorded as unplaced, the closing reports that a record went unclassified without its contents, and no section it could have reached — To-dos, Today, Ahead — calls itself empty, its index count marked incomplete. The entries `gathering.md` §Day kind reads as evidence of the day's kind — a holiday, a closure, the user's own leave — are neither withheld nor reported.
- Today holds the personal occasions only, and one text line naming the rest reason, with no area. Ahead keeps its rule for the personal area, and where the next local date is a working day (`gathering.md` §Day kind) also lists that day's work occasions — only the user's own occasions on the calendars of an area the user's instructions identify as work, the occasions alone, each with its time, all-day and record-time precision kept. They bring no project, preparation, opening line, free-time estimate, masthead fact or "what left" line. Where Ahead holds any such occasion, every Ahead line carries its area; where it holds only those, Ahead opens with the line "tomorrow's work schedule" in `<language>`. Where no area is so identified, there is no preview, whatever `<personal area>` is. Where such a calendar was not read, or only in part, Ahead says so and its count is marked incomplete, and Ahead stands even with no line; the closing names the calendar's failure without its items.
- Every sentence the brief derives stays within the personal area and that preview: the opening's ranking and free-time line, the closing's coverage, failures, withheld projects, questions and "what left", every claim that a section is empty, every link, and the facts the masthead's reading rests on. The weather line and card with their Open-Meteo attribution, and the closing's weather source or failure (§Shape Closing) and its failed-source lines for the calendars `gathering.md` §Day kind reads, are shared and stand outside that scope.
- With `<personal area>` `none`, the brief places no item and no personal occasion — the preview, identified on its own, still stands — and the closing says the personal scope could not be established because no area is marked personal; it does not call any section empty, and the Opening carries that notice in place of its line saying there is none.
- The brief is laid out as a one-area brief (`SKILL.md` §Settings): no part heading and no area on its lines, apart from Ahead's area words above.

## Shape

In this order:

- **Weather** — where the brief has weather (`gathering.md` §Weather), one line under the date, before the sections, in the reply and the saved brief: the place, the condition, the temperature with its forecast time, today's high and low, and the precipitation peak with the hours it falls in, listed separately or as contiguous ranges, never one span bridging separate hours, or, where every hour's probability was read and none is above 0, that no precipitation is expected. On the page it is Today's weather card (`visual.md` §Sections).
- **Opening** — what the reader must know before choosing their first act, one line each, each in its own standing, across every area, each line naming the area of the item it concerns, or each area it spans; a line about no item or occasion names none.
  - The to-dos already costing someone, then those whose cost begins before the day's next fixed occasion; a chain by its first open step; within a tier, by impact on what the user is responsible for, whatever the area.
  - A choice the day or a later fixed point forces on today's time, and an estimate or open question that would change the first act. Time the user is away counts as such a point: on the last working day before it, and today where half-day leave begins later today, the line says so beside the work it cuts off.
  - The user's own work that most bears on what they are responsible for, where it needs effort today and no record presses it: one line naming its next step, marked as an estimate (§Statement and estimate), with the free time today's calendar leaves for it, leave hours excluded, or that none is left. Where a line above already names that work, this line is left out.
  - Where there is none, one line says so.
- **Waits** — what waits on what, across every area, as §Waits states.
- **One part per area**, by default in `<areas>` order (**Order** below), under a heading naming the area. Each part holds the four sections below, filled only with its area's items. With one area, the four sections stand without a part heading (`SKILL.md` §Settings).
- **To-dos** — every to-do, as a checklist, in order of impact on what the user is responsible for in that area. A chain's steps keep their order. Urgent wording raises nothing: what makes an item today's is given as the fact.
- **Push forward** — each framed as the next step toward what the record shows it serves.
- **Open, not today** — every open act that is the user's under condition 2 and not owed today, a promise item excepted (§Promise items). One line each, with the fact that keeps it out of the to-dos. Where its standing has gone stale — past due, nothing waiting — the decision about it is put as a question beside its line.
- **Updates** — news that is not the user's own act or message.
  - It is shown while it still changes the reader's day or has changed since it was last told: an event once; a state while it holds, restated in one line with since when.
  - A dated change says when it lands. One ahead that bears on the user's work is a state until it lands.
  - A measured quantity is news only when its change moves the item's standing against the line it is held to.
- **Today** — the day's occasions from the user's own calendars and records, across every area in one time order, each marked with the area of its source, each time from a record labelled as a record time, half-day leave among them with its hours where known. A conflict among them, an occasion inside leave hours included, is stated with the choice it forces.
- **Recent work** — as `recent-work.md` states.
- **Ahead** — the next day's shape; on the week's first working-day brief (`gathering.md`), the rest of the week; and the occasions the user's open work leads to; in the same one time order and marking.
- **Closing** — what bounds this brief's coverage and what only the user can supply: the as-of time; how far back each read went, and what was covered of a source too large to read whole; the sources that failed, with what was tried; what ran without a dependency a step names; what no route could read or no check could reach; the closable projects an area's instructions withheld (§Promise items); questions for the user; where `<weather location>` is set, its source (Open-Meteo, with its CC-BY 4.0 attribution) or its failure; and what left the previous brief with no place here, or that none was found, grouped by baseline where the areas' baselines differ (§Continuity). A line about one source sits within the closing, under that source's area; every other line, the as-of time included, stays shared.

Today and Ahead carry no verdicts; another person's state appears only beside an item that depends on that person. Each item is placed once, with the project or line of work it belongs to named on the item; the opening, Waits and Ahead restate by title. An empty section is left out, except to-dos and today, which say that they are empty; an area with no items at all is one line saying so, which stands as its part. An empty area, to-dos or today any of whose sources went unread or were read only in part says which and how far, not that it is empty; the closing names those sources.

- **Order** — the order above is the default skeleton. The run may order the area parts, and the sections after the opening — Waits, those within each part, Recent work, Today and Ahead — by the day's importance; the opening stays first and area parts never interleave. On the page, Today normally sits on the first screen (`visual.md` §Masthead).

## Writing

- An item opens with its point in a short title: an update with what changed; a to-do with the next act given the current state, the person it concerns, and what it is due to where the record shows it. An item the reader can judge from that ends there. Where a record admits more than one way to discharge an obligation, such as delivering or re-dating, the to-do names the obligation and those ways.
- The body carries what changes the reader's next choice — the order of acts, the exception that would reverse it — beside the act it bears on, and ends where that choice stops changing. Values the brief compares are written compactly in the text, and a figure draws them. Reference figures and history stay behind the link.
- Wherever an item is restated, a figure included, it names the same act, the same owner of the remaining decision, and the same standing. A decision left to the user is not rewritten as an instruction, and a claim gains no certainty by being repeated.
- A list holds only parallel entries that answer one question, numbered where their order matters. A course of events the reader must follow stays a short paragraph that keeps cause with result.
- A thing is called by its name in `<language>`; an identifier sits beside the name where the reader needs it to act, and never replaces it, except for content its source restricts (`SKILL.md` §Boundaries).
- Each item ends with a link to its source record. In the saved brief and the reply, a Claude Code session's source link is what `gathering.md` §Candidates records for it, as text with no address.

## Statement and estimate

The brief keeps what a source states apart from this run's own reading, in three standings: stated, proposed, estimate.

- A claim keeps the standing its source gives it.
- A reading of this run's own is written only where it changes today's act, says which of the user's work a piece of news touches, places an item or occasion in an area, or reads a promise item's ownership where §Promise items marks it an estimate, or its session hold. It is marked as an estimate in `<language>`, beside the observed facts and the source link it rests on. One held weakly says what would settle it.
- By the user's choice, the morning masthead may carry one further estimate: the reading that connects the day's concept to the day's observed situation, for widening the user's vocabulary. It is marked as an estimate beside the facts and source links it rests on, establishes no item's standing, priority, owner, cause, deadline or to-do, and does not extend to the opening, the items or the closing.
- By the user's choice, a paragraph of the recent-work section may link its events, in words or by their placement, by a cause no record states. The link is marked as an estimate and stands only beside the quoted words or record excerpt it rests on; it establishes no item's standing, priority, owner, deadline or to-do, and does not extend beyond those paragraphs.
- Facts or items placed together invite a relation. It keeps the standing the records give it, and the brief says so where no record states it; a record this run may read that could settle it is read first. Where the run can read for one of several competing claims and not the others, it says so beside them: what reach supplies is not support.
- An inferred owner, cause, duty, deadline or commitment is never written as fact, and never makes a to-do by itself.

## Continuity

Each brief's file opens with the mode and personal-area marker `SKILL.md` step 7 writes; a file without one counts as `working`. The previous brief is chosen per area, each read as of its latest refresh checkpoint where `morning-brief:refresh-brief` appended any, and only that area's items are taken from it:

- For `<personal area>`: the latest brief before this run, today's file included, of either mode whose marker names the same area; a brief marked for another area or `none` is no baseline, and an unmarked brief is one where it holds a part for that area or is a one-area brief for it.
- For any other area: the latest brief before this run, today's file included, not in `rest` mode.
- An area with no such brief has no prior comparison, and the brief says so where it would compare.

Those items are candidates again: nothing carries over without today's check. A superseded checkpoint gives candidates only, and a brief's Waits section (§Waits) and recent-work section (`recent-work.md`) give none.

- The saved file keeps the user's words verbatim and visibly apart from the run's own: every checkbox is written unticked, and a carried note is quoted and attributed beside its item.
- A tick or a note is the user's report. Where the record speaks, the record decides. A record is silent on an act only where the act would leave no trace in it: where the thing delivered would appear in a record read to its latest activity and does not, the record has spoken. Where it is silent, the report stands for the user's own part, and what it says of another person's act stays attributed to the user until that person's record shows it.
- Where an item's standing differs from its area's previous brief, the fact that moved it is stated where the item now stands, or in the closing where it has no place; a completion the recent-work section shows, verified at its owner, has its place there. A tick the record confirms needs neither.
- A to-do still open is listed as it stands now, with since when it has been open, not in the previous wording.
