# Selection

Read at steps 0 and 3–5 of the procedure, and by the `morning-brief:refresh-brief` skill.

## Verified

A candidate is verified when this run has read its source record to its most recent activity.

- A fact is used as fact only from the record that owns it. Who a record names — asker, owner, counterpart — is such a fact. Who decides a schedule is such a fact, from the record that names that role; the schedule's owning record is their latest statement. Where none names one, the conflicting statements are shown with authors and times, and neither is written as fact.
- Any other carrier — a relay, a transcript, a summary, someone's mention — points there. What it carries keeps that attribution, with its time, wherever it is written, titles included.
- The owning record is reached through records. Where no route reaches it, a condition only a carrier speaks to holds at the carrier's standing: the item stands in its section, marked unverified at its owner. Unreached is for a condition no record speaks to.

## To-do

A to-do is listed only while all three hold at its source's current state:

1. **Open.** The action is not yet done, resolved or answered — by the user or by anyone, in this record or in an adjacent tool. Completion is the thing delivered, decided or handed over; an acknowledgement, a reaction or a promise is not. Where part is discharged, only the part still owed remains.
2. **The user's.** They were asked, or they committed, or a record names them for the act, which needs no ask. A record naming a group — more than one possible actor — or their authorship only infers it; a role, repository or channel the record shows only the user holds is the user. The user's own record of a commitment is a commitment. An occasion makes a to-do only where the record shows what the user owes to it; attending is not owing.
3. **Owed today.** A record shows another's work held on the act now — said by them, or set in that work's own state, queued behind it or marked blocked by it — or a loss that falls today. Instances, not its full extent: a deadline today, at the working day's end where it has no hour; a fresh ask to the user by name since their last act on the item; a date the user gave someone else, which is that person's deadline and stays owed each day until delivered or re-dated; a later step owed today that stalls on it. A date the user set only for themselves, once past, is a fact and not today's, and a gate nobody has reached yet is structural. A relative date resolves against its record's timestamp.

Every candidate that could be the user's open act gets an independent check, whatever its provisional verdict: a fresh-context subagent tests each condition both ways. Candidates that one record read settles share a check, and the steps of one chain are settled together. The checks run in parallel, and none is skipped to save time.

- **Hand-off**: the three conditions and the read-to-latest-activity criterion; who the user is; the current time; the candidate with its source, its history and any mark the user left on it; the chain it belongs to; and the Return below, with the session-id rule of `gathering.md` §Candidates.
- **Return**: for each condition, held, failed or unreached, with the link of the record read — for a Claude Code session, its reference as `gathering.md` §Candidates records it — and that record's latest-activity time; and the action confirmed.
- A return counts only as far as it shows a record read to its latest activity.
- All three held: a to-do, listed as the action confirmed. A step owed today because a later one is stands only as far as that later one stands.
- Open and the user's, not owed today: push forward where what a later request to this assistant could produce would change what the user can do before the item's next dated point, or today where it has none; otherwise open, not today.
- Open or the user's failed: dropped, with its reason. An action dropped because the user's part is only inferred stays visible as an estimate on its news.
- A condition unreached: checked once more, then named in the closing with its provisional verdict, its source link and the missing condition.

## Promise items

Where the user's instructions keep promises as tracker projects (`gathering.md` §What the brief needs established), five kinds of item go to push forward by their kind, not by the judgment §To-do gives an open act not owed today, unless the check below makes the act a to-do. Each is the user's because its promise is — the user leads its project, or the project has no lead and its issues name the user, as assignee or creator, a reading marked as an estimate (§Statement and estimate) where they name more than one person — or because its own record names the user for it.

1. **An unheld post-merge step issue** — an open issue for a step after a merge, of the kinds the user's instructions send to push forward. It is unblocked as the user's instructions define it; where they define it no further, every issue it is recorded as waiting on is completed. No live session is working it: a session the records show running, not stopped or finished, holds it where its branch, worktree or title carries the issue's identifier as a whole token, case ignored, read from the session records (`SKILL.md` §Boundaries) and not from the issue's status — the run's reading, marked as an estimate (§Statement and estimate). Framed as the step, with no session working it.
2. **A pending decision of the user's** — an open question the project's chart lists with the user named as its decider, still unsettled by the decision comments read as `gathering.md` reads them, and on which no named step waits. Framed as the decision with what it would open. A question a step waits on is an open act and goes through §To-do, as one candidate whose source is the record where it is to be answered (`gathering.md` §Candidates).
3. **A closable project** — a project gathered for its promise, in a status other than completed or canceled, that has held at least one issue, holds no open issue, and keeps its chart in its description. Framed as the close a session makes with its closing note, not as an act of the user's. Where the area's instructions hold its closing scope open for a decision not yet made, none within the scope held open.
4. **A closed project still holding an issue** — a completed or canceled project holding an issue that was open at its close and is open still. Framed as the user's review of that close, with the issue: the close may have been the user's own act, so no session reopens it.
5. **A refused go-ahead** — the latest go-ahead issue filed for a step, closed in the status the user's instructions give a refusal, while any issue it gated — the step, or an issue its cancel would cascade to — is still open. Framed as the user's next word, with its two ways out: a re-ask, filed as a new go-ahead issue, or canceling the gated issues.

Each is verified at its records as §Verified states. The independent check of §To-do runs on it, handed its promise's ownership as this section's opening states it and its kind's conditions beside the three, for an unheld post-merge step issue the session records this run read, with the time it read them, which count as that condition's record read to its latest activity, and for a pending decision the chart's decision comments in the order they were written, and returns each held, failed or unreached as §To-do's Return does. Its ownership, its kind's conditions and condition 1 place it in push forward; one that fails any of them goes through §To-do as any candidate, its ownership or hold estimate marked where it rests on one. Where conditions 2 and 3 also hold of an act of the user's — a step, a pending decision, a closed project's review, a refused go-ahead — it is a to-do; the issues of its own promise are not another's work for condition 3. A closable project stays in push forward. A condition unreached — session records the host does not offer, a chart no route reads, issue times that do not show what was open at a project's close — is named in the closing as §To-do names an unreached condition.

## Shape

In this order:

- **Opening** — what the reader must know before choosing their first act, one line each, each in its own standing, across every area, each line naming the area of the item it concerns, or each area it spans; a line about no item or occasion names none.
  - The to-dos already costing someone, then those whose cost begins before the day's next fixed occasion; a chain by its first open step; within a tier, by impact on what the user is responsible for, whatever the area.
  - A choice the day or a later fixed point forces on today's time, and an estimate or open question that would change the first act.
  - Where there is none, one line says so.
- **One part per area**, by default in `<areas>` order (**Order** below), under a heading naming the area. Each part holds the four sections below, filled only with its area's items. With one area, the four sections stand without a part heading (`SKILL.md` §Settings).
- **To-dos** — every to-do, as a checklist, in order of impact on what the user is responsible for in that area. A chain's steps keep their order. Urgent wording raises nothing: what makes an item today's is given as the fact.
- **Push forward** — each framed as the next step toward what the record shows it serves.
- **Open, not today** — every open act that is the user's under condition 2 and not owed today, a promise item placed by its kind excepted (§Promise items). One line each, with the fact that keeps it out of the to-dos. Where its standing has gone stale — past due, nothing waiting — the decision about it is put as a question beside its line.
- **Updates** — news that is not the user's own act or message.
  - It is shown while it still changes the reader's day or has changed since it was last told: an event once; a state while it holds, restated in one line with since when.
  - A dated change says when it lands. One ahead that bears on the user's work is a state until it lands.
  - A measured quantity is news only when its change moves the item's standing against the line it is held to.
- **Today** — the day's occasions from the user's own calendars and records, across every area in one time order, each marked with the area of its source. A conflict among them is stated with the choice it forces.
- **Ahead** — the next day's shape; on the week's first brief, the rest of the week; and the occasions the user's open work leads to; in the same one time order and marking.
- **Closing** — what bounds this brief's coverage and what only the user can supply: the as-of time; how far back each read went, and what was covered of a source too large to read whole; the sources that failed, with what was tried; what ran without a dependency a step names; what no route could read or no check could reach; the closable projects an area's instructions withheld (§Promise items); questions for the user; and what left the previous brief with no place here, or that none was found. A line about one source sits within the closing, under that source's area; every other line, the as-of time included, stays shared.

Today and Ahead carry no verdicts; another person's state appears only beside an item that depends on that person. Each item is placed once, with the project or line of work it belongs to named on the item; the opening and Ahead restate by title. An empty section is left out, except to-dos and today, which say that they are empty; an area with no items at all is one line saying so, which stands as its part. An empty area, to-dos or today any of whose sources went unread or were read only in part says which and how far, not that it is empty; the closing names those sources.

- **Order** — the order above is the default skeleton. The run may order the area parts, and the sections after the opening — those within each part, Today and Ahead — by the day's importance; the opening stays first and area parts never interleave. On the page, Today normally sits on the first screen (`visual.md` §Masthead).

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
- A reading of this run's own is written only where it changes today's act, says which of the user's work a piece of news touches, places an item or occasion in an area, or reads a promise item's ownership or session hold (§Promise items). It is marked as an estimate in `<language>`, beside the observed facts and the source link it rests on. One held weakly says what would settle it.
- By the user's choice, the morning masthead alone may carry one further estimate: the reading that connects the day's concept to the day's observed situation, for widening the user's vocabulary. It is marked as an estimate beside the facts and source links it rests on, establishes no item's standing, priority, owner, cause, deadline or to-do, and does not extend to the opening, the items or the closing.
- Facts or items placed together invite a relation. It keeps the standing the records give it, and the brief says so where no record states it; a record this run may read that could settle it is read first. Where the run can read for one of several competing claims and not the others, it says so beside them: what reach supplies is not support.
- An inferred owner, cause, duty, deadline or commitment is never written as fact, and never makes a to-do by itself.

## Continuity

The previous brief is the latest `<dir>/<YYYY-MM-DD>.md`, read as of its latest refresh checkpoint where `morning-brief:refresh-brief` appended any. Its items are candidates again: nothing carries over without today's check.

- The saved file keeps the user's words verbatim and visibly apart from the run's own: every checkbox is written unticked, and a carried note is quoted and attributed beside its item.
- A tick or a note is the user's report. Where the record speaks, the record decides. A record is silent on an act only where the act would leave no trace in it: where the thing delivered would appear in a record read to its latest activity and does not, the record has spoken. Where it is silent, the report stands for the user's own part, and what it says of another person's act stays attributed to the user until that person's record shows it.
- Where an item's standing differs from the previous brief, the fact that moved it is stated where the item now stands, or in the closing where it has no place. A tick the record confirms needs neither.
- A to-do still open is listed as it stands now, with since when it has been open, not in the previous wording.
