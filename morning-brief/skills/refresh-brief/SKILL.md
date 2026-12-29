---
name: refresh-brief
description: Refreshes today's morning brief at a checkpoint the user picks — re-reads every item at its source, checks what newly became the user's to-do, and lays the day's movement over the morning text on the same page and in the same day's file. Use when the user asks to refresh or update today's brief ("브리프 갱신", "브리프 다시 읽어줘", "where does today's brief stand"), once today's brief exists.
model: opus
effort: medium
skills:
  - aitesis:inquire
  - explain:explain
---

# Morning brief, refresh

A refresh is a checkpoint on today's brief, made when the user asks for one. It reads the day's movement and lays it over the morning text; it does not rewrite the brief. The `morning-brief` skill's Dependency and Boundaries hold here unchanged. `references/…` below names that skill's files: `${CLAUDE_PLUGIN_ROOT}/skills/morning-brief/references/`, the `morning-brief` folder beside this skill's own. Every text a refresh writes follows `references/selection.md` §Writing.

## Settings

- `<dir>`: `${user_config.output_dir}` where the host substituted a non-empty value for it; otherwise `${CLAUDE_PLUGIN_DATA}` — the directory the `morning-brief` skill saves to.
- `<language>`: `${user_config.language}` on the same test; otherwise the language of today's brief.
- `<session link>` and `<phone session link>`: `${user_config.session_link}` and `${user_config.phone_session_link}` on the same test; otherwise none. The merge writes each into the page's record in place of the value there, so the redraw uses the current setting.
- `<weather location>`: `${user_config.weather_location}` on the same test; otherwise none.
- `<buttons>`: `${user_config.button_connector}` and `${user_config.button_tool}`, set only where both are non-empty on the same test. Where it is set, or the page's record holds `buttons`, `references/buttons.md` §Refresh adds to the reads, the merge and the checkpoint.
- `<mode>` and `<personal area>`: read from the marker that opens today's file (`references/selection.md` §Continuity) before `<areas>` is settled; a file without one is `working`. In `rest` mode, `<areas>` is the personal area alone, and `references/selection.md` §Rest day governs every read, placement and line of this checkpoint.
- `<areas>`, outside `rest` mode: the area parts today's brief has, with any part a checkpoint has added, in their order, each kept whether or not the `morning-brief` skill §Settings still names it. A brief without area parts is refreshed as one area: no area parts, no grouping by area, and no area shown on its arrivals or occasions, whatever §Settings names. Otherwise a new arrival's or occasion's area is read from that §Settings as `references/gathering.md` §Candidates states and matched to the part for the same area, however its heading is worded; where §Settings places its source in no area, the run estimates it into one of these parts, the part today's brief already put that source in, where it did, and one whose area has no part goes into a part for that area added after the others, appended to the record's `order`.

```lean
/-!
How to read this block. It is core Lean 4 and elaborates as written, and you are the model it is
written for: you read it, and by inference over the context you settle each element it leaves
open. Every `axiom` is one of those judgments — a black box to the contract, yours to make from
the material in front of you; its doc comment says what you judge there, and nothing in this
block decides it for you. Every `def`, `inductive`, and `structure` is fixed by the contract.
The block fixes which acts a refresh takes and in what order; how each act is carried out is the
prose below.
-/

namespace MorningBriefRefreshBrief

noncomputable section

/-- The session's context at the moment of the request: the conversation, today's saved brief
    with any earlier checkpoints, the live page at `<dir>/artifact-url` where one exists, and the
    connected tools. -/
axiom Context : Type

/-- An item: an entry under the morning brief's To-dos, Push forward, Open, not today, or Updates,
    or an arrival an earlier checkpoint of this skill added. The opening, Today, Recent work, Ahead
    and Closing are not items; their lines follow the items they restate or mention. -/
axiom Item : Type

/-- What the session observes by a read: `briefSaved` — today's `<dir>/<YYYY-MM-DD>.md` exists;
    `requested` — the user asked for this refresh, in their own turn here or in words another
    session relays from their turn there; `daySession` — this session is the day session
    (`morning-brief:daily` §The day session); `pageable` — the host has an
    artifact tool and the page at `<dir>/artifact-url`, shared with no one beyond its owner, declares
    the page contract and carries a record dated today whose mode, and in `rest` mode its personal area, match today's file's
    marker, a record or file without them counting as `working`, and whose record and file still
    hold the morning brief with the as-of time this refresh read at its start; it is read again on
    each page a refusal hands back. -/
structure Observed where
  briefSaved : Bool
  requested  : Bool
  daySession : Bool
  pageable   : Bool

/-- When an item entered the brief; kept apart from where it stands now. -/
inductive Arrival
  /-- the morning brief carried it -/
  | morning
  /-- a refresh added it, at that checkpoint's time in the reader's zone -/
  | atCheckpoint (time : String)
  deriving DecidableEq

/-- Where an item stands now, read against the morning brief. -/
inductive Standing
  /-- the act the item names is done, by the user or by anyone; for an update, the state it
      reported has ended or its dated change has landed -/
  | done
  /-- part is done, or the item moved, and something is still owed or still holds -/
  | doneWithRemainder
  /-- no record shows it moved since the morning brief -/
  | unchanged
  /-- the act is no longer the user's or no longer owed: reassigned, cancelled, or withdrawn -/
  | noLongerOwed
  /-- the act's completion would leave no trace in any record, and none speaks to it -/
  | noRecord
  deriving DecidableEq

/-- **Your judgment**: when each item entered, read from today's file and its checkpoints. -/
axiom arrival : Context → Item → Arrival

/-- **Your judgment**: each item's standing, read from its source record to that record's latest
    activity — the record that owns the act, as `references/selection.md` §Verified names it. Where
    the act would leave no trace in any record (reading a report, say) and the user has not
    reported it, the standing is `noRecord`; what did move around it, such as the report landing,
    is shown beside it. -/
axiom standing : Context → Item → Standing

/-- **Your judgment**: candidates not yet in the brief that could be the user's open act, a promise
    item, or an update, gathered as `references/gathering.md` states; in `rest` mode, only those
    `references/selection.md` §Rest day places in the personal area. The latest earlier
    checkpoint's read-start time, or the morning brief's as-of time where none exists, only dates
    what is new. -/
axiom arrivals : Context → List Item

/-- **Your judgment**: a candidate passed the three conditions of `references/selection.md`
    §To-do in a fresh-context check that read its record to the latest activity. Arrivals that
    could be a to-do, and existing items whose record moved, both take it; it is not asked of a
    promise item (§Reading). -/
axiom checked : Context → Item → Bool

/-- **Your judgment**: the item's morning wording now states, as fact or as estimate, something
    its record contradicts, so leaving it would mislead. Done items are struck through, not
    reworded; every other wording stays as the morning wrote it. -/
axiom misleads : Context → Item → Bool

inductive Act
  /-- say why nothing runs: no brief today yet, or no request -/
  | decline
  /-- the refresh runs in a session of its own, launched here (§When) -/
  | handOff
  /-- re-read every item of the brief at its source, the day's occasions, and the weather -/
  | reread
  /-- the full three-condition check on every arrival that could be a to-do and on every existing
      item whose record moved, a promise item excepted (§Reading) -/
  | checkArrivals
  /-- the page's record: read from the live page, this checkpoint merged into it, its `rc`
      read as `references/visual.md` §Layout states -/
  | updateRecord
  /-- the whole page redrawn from that record: the overlay, then each item in place -/
  | redraw
  /-- re-read what is about to go out against `references/visual.md` and the morning-brief
      skill's step 5: times from the clock, every link this checkpoint adds, the Open-Meteo
      attribution link aside, to a record this run read; the morning's links stay pointed at the records the morning read -/
  | selfCheck
  /-- republish the page at its address -/
  | publish
  /-- append the timestamped checkpoint block to today's file, where it is still the brief this
      refresh read (§The saved file) -/
  | appendCheckpoint
  | reply

/-- One refresh. Nothing runs before today's brief exists or without the user's request, and the
    day session reads and publishes nothing itself. -/
def refresh (o : Observed) : List Act :=
  if !o.briefSaved || !o.requested then [.decline]
  else if o.daySession then [.handOff, .reply]
  else
    let page := if o.pageable then [.updateRecord, .redraw, .publish] else []
    [.reread, .checkArrivals] ++ page.take 2 ++ [.selfCheck] ++ page.drop 2 ++
      [.appendCheckpoint, .reply]

/-- An arrival enters the to-dos only through the check. -/
def admitsAsToDo (c : Context) (i : Item) : Bool := checked c i

/-- A done item, or one no longer owed, is struck through and recedes in place, and is listed in
    the overlay's fold; every other standing keeps full weight in place. -/
def recedes : Standing → Bool
  | .done | .noLongerOwed => true
  | _                     => false

end

end MorningBriefRefreshBrief
```

## When

- Only on the user's request, at a moment they pick — about once or twice a day. Nothing schedules it.
- `handOff` — a session `refresh::<YYYY-MM-DD>-<HHMM>`, spawned as `/stint` lays out for the regular type (load it first), from this session's working directory, without `--worktree`, since it edits no repository. Its brief quotes, with this session's id, the user's request and what the user has told this session about where an item stands, has it invoke this skill, and ends with its §Reply sent to this session. This session answers to the user for that refresh: it gives them that reply, or what stopped it, as its own `reply`, then retires that session as `/stint` lays out.
- Each refresh is one checkpoint. Refreshes stack through the day. The next morning's brief is a full new run; its Continuity reads the latest checkpoint only as candidates, and nothing carries over without that day's check.
- A checkpoint is the block that opens with the marker `<!-- morning-brief:checkpoint HH:MM -->` (read start, reader's zone); any other block in today's file is read as a carrier pointing to records, except the recent-work block (`references/recent-work.md` §Saved), which yields no arrival, and a checkpoint marked superseded is read only as candidates.

## Reading

- Re-read every item at its source to the latest activity, through the connected tools directly, and the day's occasions as Today reads them (`references/selection.md` §Shape). Gathering the arrivals follows `references/gathering.md` whole, through `/inquire`; a question `references/selection.md` §Questions asked once does not place is no arrival. Accuracy outranks cost: no read is shortened to save time.
- An arrival that could be the user's open act, and an existing item whose record moved, get the full fresh-context check of `references/selection.md` §To-do; an existing item that now passes becomes a to-do of its area while staying in its morning section: its entry in this checkpoint carries, with its standing, that it is now a to-do, and the summary bar and the checkpoint block count it among the to-dos; and one that no longer holds takes `done` where its act was done, `noLongerOwed` where it was reassigned, cancelled or withdrawn, and `doneWithRemainder` where it moved and still holds. Only an arrival whose three conditions held is shown as a to-do; any other arrival is placed in the section its verdict gives it in its area's part, and a dropped arrival appears only in the checkpoint block with its reason. A promise item, recognized by reading its source as `references/selection.md` §Promise items does, takes no `references/selection.md` §To-do check at a refresh: an existing one keeps its morning placement and its standing is read from its record, and an arrival goes to push forward.
- In `rest` mode, occasions, items and arrivals outside the personal area are set aside before any check, count, drawing, checkpoint line or reply — work arrivals never appear among the dropped ones — apart from `references/selection.md` §Rest day's notice, without contents, that a record went unclassified. The morning's Ahead rows, its preview of the next working day included, stay as the morning wrote them, take no standing of any kind — restating or mentioning — and keep their place in Ahead's count; the calendar lane holds only today's re-read personal occasions. With `<personal area>` `none`, the checkpoint places no personal entry, keeps the morning's preview rows, and repeats the closing's note that no area is marked personal.
- With `<weather location>` empty, the page's record holds no weather reading. Where it is set, the weather is read again as `references/gathering.md` §Weather states, its storage, reuse and fallback included; at the merge, the page's record takes the reading that section leaves standing, shaped as `references/visual.md` §Sections gives `weather`, and holds none where none stands, so the card goes, and with a reading takes `weatherLabels` in `<language>`; a failed read is named in the checkpoint.

## The page

Where the page at `<dir>/artifact-url` is `pageable` (the Lean block's `Observed`), read its record (`references/visual.md` §Figures), merge this checkpoint into it, and redraw the whole page through the page's own renderer, which draws the overlay too. The morning page's layout, order, masthead and Today stay as the morning set them, apart from what `references/visual.md` lets a redraw change, Today's band as its §The page's contract with refresh states; the bullets below are what the redraw shows. Where the page's renderer cannot draw a link or a Claude app link that `references/visual.md` §Layout gives the merged record — a session link's `href` where `<session link>` is set and the renderer has no session-link handling, a phone's session link where `<phone session link>` is set and the root's `data-brief-contract` does not hold `phone`, or a Claude app link where it does not hold `rc` — and wherever the root's `data-brief-contract` does not hold `today`, whose renderer draws none of what `references/visual.md` §The page's contract with refresh lists for `today`, that part is drawn only once a morning run writes the page again, and this checkpoint's closing says so once. Where it holds `today` but not `weather-card`, the merge drops the record's weather instead of taking the new reading; where `references/gathering.md` §Weather leaves a reading standing, the closing says once that this page cannot draw it and that a page a morning run writes draws the weather card. Republish at the same address. After a refusal that hands back a newer live page, test that page the same way; where it passes, merge into its record and redraw again. Without such a page, or where the returned page fails that test, nothing is merged or published and the refresh lives in the saved file and the reply, as §The saved file and §Reply allow. `references/visual.md` governs figures, colors and density.

- **Overlay.** Directly under the masthead; on a brief without area parts, the items share one lane and one summary group:
  - A day axis: a lane for each area in the day's area sequence and one for the calendar; a mark at the brief's time and at this checkpoint's; and a mark where each item moved, labelled with its time, its actor, and its standing's glyph and word. Marks too close to read apart become one cluster that shows a glyph and word count for each standing it holds, and opens a short list of times, titles and item links.
  - The calendar lane shows the day's occasions as §Reading's re-read now shows them, each as `references/visual.md` §Sections gives Today's occasion list, with its area as text where the brief has area parts, and half-day leave as its shaded interval where its start and end are known. It links to the morning's occasion list in Today only where a matching occasion is rendered there and is still current.
  - Below the axis, a summary bar with one cell per item in its standing, grouped by area in the day's area sequence, what is still owed leading in each area, beside a legend that names each standing with its glyph; every item where `recedes` holds, of every area, is listed under one collapsed "끝난 일 N개" (in the brief's language).
- **Items.** Each item stays where the morning put it, in its morning wording. Where `recedes` holds, the item shrinks to its struck-through title and one standing line, at low weight, so a finished item is never shown at full weight twice; any other item keeps its weight, with its current standing written in its standing slot as one group: the label, the time, who acted, and what remains. An arrival is marked with its arrival time beside its current standing; one an earlier checkpoint added stays where that checkpoint put it. "Now a to-do" is a separate axis, like the arrival tag: it shows beside the item's standing, never in place of it.
- **Wording.** The morning text is kept as it was, because a reader who meets their morning words again recalls where they left the work. Only where `misleads` holds is a line reworded, on the page alone. An opening, Ahead or Closing line marked as restating an item takes that item's strike or standing, apart from a rest day's Ahead (§Reading); a line marked as mentioning one keeps its text, and, apart from a rest day's Ahead, the item's standing shows where `references/visual.md` §The page's contract with refresh places it; where a closing line names an item without a mark, the correction goes in this checkpoint's closing lines. A line saying a part or section is empty is reworded once an arrival lands there, and a line saying an area's To-dos are empty once an item of that area becomes a to-do.

## The saved file

Where today's file still holds the morning brief with the as-of time this refresh read at its start, append a block that opens with the marker `<!-- morning-brief:checkpoint HH:MM -->`, HH:MM the clock when the reads start, followed by the heading "HH:MM 갱신" in the brief's language, to today's `<dir>/<YYYY-MM-DD>.md`. It lists, without checkboxes, each item's arrival and standing as labels with time and actor and the arrivals with their verdicts (dropped ones with their reason), grouped by area in `<areas>` order; the weather lines `references/gathering.md` §Weather stores; then closing lines: the as-of time, how far back each read went, what could not be reached, and questions for the user, placed as the morning Closing places them (`references/selection.md` §Shape). The morning brief above it is not edited; its checkboxes stay unticked as `references/selection.md` §Continuity states. Where that as-of time changed, a rerun has replaced the brief: append nothing.

## Reply

The checkpoint's summary — counts by standing, what remains owed today, the arrivals — and the page link, or the saved file's path where no page carries the checkpoint. Where the brief was replaced (§The saved file), the reply says so and carries none of the checkpoint.
