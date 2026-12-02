# Recent work

The section "지난 작업" (in `<language>`): the projects the user's work touched in the range, what changed on each, and how the sessions behind it connect.

## Range

- The range ("대상 구간") runs from the first-run start of the previous day file — the latest `<dir>/<YYYY-MM-DD>.md` dated before today — to this run's start, its end ("기준 시각"). A fact dated after the end belongs to the next range.
- Each day file opens with the marker `<!-- morning-brief:first-run <ISO 8601 time with offset> -->`, the start of that day's first run. A run whose day file already holds the marker keeps it; one whose day file holds a brief without the marker writes the as-of time of the morning brief in it — the brief above any refresh checkpoint — followed by ` inferred`; any other writes this run's start.
- Reading the previous day file: its marker; without one, the as-of time of its morning brief, above any refresh checkpoint; with no previous day file, the start of the previous working day in the reader's zone. A marker marked ` inferred` is read as a fallback. Under a fallback the heading states where the range starts and the closing says the start was not recorded.
- The heading carries the range with dates and times, e.g. "지난 작업 · 12/1(화) 07:02 – 12/2(수) 07:02".

## Reading

- Sessions: run the digest command `SKILL.md` §Dependency gives, with the range's start and end, each with the reader's zone offset, so the times it emits are the reader's. Its output is a carrier: it points to records with their provenance, states nothing as fact and judges nothing. Exit 3 leaves the transcripts unread, as §Dependency states; exit 2 means this run's arguments were wrong, and the run fixes them and runs it again; any other non-zero exit is a script failure, named as one in the closing; a `summary.unreadable` above 0 leaves them read in part, and the coverage is marked incomplete the same way.
- Whose words a turn is: a quotation of the user is chosen from `user_turns` where the turn's text and context, read with its provenance (`origin`, `promptSource`, `entrypoint`, `turnOrigin`, `queued`, `launch_prompt`, `harness`), show the user typed it; a turn a launcher, another session or another agent wrote, a harness wrapper, or a prompt suggestion the user only accepted, is not quoted as the user's words. A slash command is quoted by its arguments.
- Whether a call acted: read from each of `calls`' tool and its outcome (`ok`); whether its `result_ids` name a record it created is read from the tool's name. A failed call acted on nothing. A call, error or pull request marked `agent` is one the session's subagent made, and counts as the session's.
- How a session began — by the user, by another session, by a schedule, or as a brief rerun or a one-line test session — is read from its `derived` sources, `parent`, `spawned_by`, its `first_prompt` (given whether or not it falls in the range), its `names` and what it did, for §Rows' count by kind.
- Where a run stopped: its `errors`, `ended_with_error` and failed calls, read with its `closing`.
- Results are read at their owners, as `selection.md` §Verified states: the code host, Linear (each area's workspace), and the documents, threads and canvases a session acted on. Repositories come from the sessions' `cwds`, else from repository links in the previous brief and connected records; each is listed per repository, and the closing names the repositories covered. A mentioned issue (`mentions`) is looked up only where its key is a team key of a connected Linear workspace. Another author's pull request counts for a project only where a record connects it: a session acted on it, or the user reviewed, commented on or merged it.
- A claim only a session's own `closing` makes is written as "세션 보고 HH:MM", at its `closing_at`. A reachable owner left unread is named in the closing.
- An act of the user's own in a project's record, with no session behind it, makes the project touched.

## Rows

- A row is one project touched in the range: a Linear project; else a Linear issue; else a repository line; else a thread; a session none of these reach is "미배정".
- A session joins a project only on a connecting record: the issue, pull request, document or thread it acted on, a chart it opened, its spawn line's parent, or its fork header. A shared repository or a passing mention (the digest's `mentions`) calls for a lookup, never a grouping. A session spawned by a resident session at the user's request is rooted at that request's turn.
- A project enters only where the range holds a result, a stop, a remainder at the end, or a session report for it. Sessions that hold none are counted in the closing.
- The closed row carries the project's name and kind; its Linear status with the time it was read, or its status at the end where a state history shows it; what changed, said in words with identifiers beside them; what remained at the end ("HH:MM 기준"); and the sessions behind it counted by kind — sessions, Stints, brief reruns, one-line test sessions. A remainder today's brief carries as an item is a marked mention of that item.
- Under the closed row, one trail line for the week's earlier days, read from this project's entries (matched by its reference) in the trail stores dated before today, taking only entries timed before the range start ("이번 주: 화 … ／ 수 …"): each day's results and quotations with their times, each under the weekday of its own time rather than of the store it sits in, and an entry with the same record and time as one already read is read once. The line takes only this week's entries; the week's first brief shows the previous week's ("지난주:").
- The opened row is a paragraph in event order — the user's words that started the work, quoted; its course; the user's later words that turned it, quoted; its results; its remainder — each part only where a record shows it. A causal link stands where a record states it; any other is written as `selection.md` §Statement and estimate allows it for this section.
- After the rows of each area, one line lists that area's Linear projects in progress with no recorded session in the range, each with its latest Linear activity (date, and actor where known) and, until sessions carry project tags, that its last session is not recorded.

## Page

- One section across the areas, its rows grouped under area words in the day's area sequence, placed as `selection.md` §Shape orders it.
- The opened row's figure is the project's session tree: an edge means "spawned", taken from the spawned session's launch record (`parent`), else from its spawn line (`spawned_by`, its ` [ref]` stripped, matched against the sessions' `names` only where exactly one session matches), else unknown; a node shows its first and last observed events in the range, never a duration; a result attaches to a node only where a record connects them ("작업한 PR #N · 병합 HH:MM"); a Stint whose work was another project's is a dim stub under its parent, counted under its own project. Nodes wrap, with a gloss in `<language>` in the body face, times in monospace, and the session name dimmed.
- A result, a stop ("멈춤") and a session report each carry their own glyph and word.
- The section's index count is its rows.

## Saved

- In the saved brief, the section sits between `<!-- morning-brief:recent-work -->` and `<!-- /morning-brief:recent-work -->`.
- Step 7 writes `<dir>/<YYYY-MM-DD>.work.json`: for each row, the project's reference, name and area, its results with times, and the quotations with times. Later runs read it only for trail lines.
