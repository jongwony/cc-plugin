# Recent work — "지난 작업" (in `<language>`)

## Range

- An area's range ("대상 구간") runs from the first-run start of that area's previous day file — the latest `<dir>/<YYYY-MM-DD>.md` dated before today whose mode and area marker `selection.md` §Continuity would admit for that area — to this run's start, its end ("기준 시각"). A result or quotation dated after the end belongs to the next range.
- Each day file carries the marker `<!-- morning-brief:first-run <ISO 8601 time with offset> -->` at the place `SKILL.md` step 7 gives it. A run whose day file already holds the marker keeps the earlier of its time and this run's start, with the ` inferred` mark of a kept inferred time; where the file holds a brief without one, it writes that morning brief's as-of time followed by ` inferred`; otherwise this run's start.
- Reading an area's previous day file: its marker's time, which a ` inferred` mark makes a fallback; without a marker, the as-of time of its morning brief, also a fallback; with no such day file, the start of the previous weekday in the reader's zone, a fallback too. Under a fallback the closing says the start was not recorded.
- The heading carries the range with dates and times, e.g. "지난 작업 · 12/1(화) 07:02 – 12/2(수) 07:02"; where the areas' ranges differ, each area's rows open with their own range instead; on the page, `visual.md` §Timeline places the ranges.

## Reading

- Sessions: run the digest command `SKILL.md` §Dependency gives once for each distinct range start, with that start and, as its end, the time it runs, and read each area's sessions from the run with its start; what falls after the range end is read only as each session's state. The run writes its output to a scratch file and reads it whole, in parts where it is large; a part it could not read leaves the coverage incomplete. Each line after the first is one session's records with their provenance. A digest that does not complete, or a `summary.unreadable` above 0, leaves the coverage incomplete; the closing says which. A session's `missing_sources` names sources it may still hold copies of.
- A session's state is written as the records show it when the run reads them: one still working as working, one finished during the run as finished, one stopped as stopped.
- A quotation of the user is the part of a turn in `user_turns` — its text, an AskUserQuestion answer not among the offered options, or a note — that reads as the user's own words; a turn can hold an agent's text the user pasted beside their own. A slash command is quoted by its arguments.
- Results are read at their owners, as `selection.md` §Verified states: the code host, Linear (each area's workspace), and the documents, threads and canvases a session acted on. Repositories come from the sessions' `cwds`, else from repository links in the previous brief and connected records; the closing names the repositories covered. A pull-request link or a mention is a pointer, not an attribution. Before looking up mentioned issue keys, the run reads the team keys of every Linear workspace it can reach; a mentioned key keys a lookup only where its prefix is one of those teams' keys. Another author's pull request counts for a project only where a record connects it: a session acted on it, or the user reviewed, commented on or merged it.
- A claim only a session's own `closing` makes is written as "세션 보고 HH:MM", at its `closing_at`. A reachable owner left unread is named in the closing.
- An act of the user's own in a project's record, with no session behind it, makes the project touched.

## Rows

- In the saved brief and the reply, where the brief has area parts, the rows are grouped under area words in the day's area sequence; the page lists by time.
- A row is one project touched in the range: a Linear project; else a Linear issue; else a repository line; else a thread.
- A session joins the project its own records show it worked on; a session without such a record is "미배정". The brief's own procedure — the runs that produce a brief or a refresh — is reading, not work on a project; a session's other work joins as any session's does.
- A project enters only where the range holds a result, a stop, a remainder at the end, or a session report for it. Sessions that hold none are counted in the closing.
- The closed row carries the project's name and kind; its Linear status with the time it was read, or its status at the end where a state history shows it; what changed, said in words with identifiers beside them; what remained at the end ("HH:MM 기준"); and the sessions behind it counted by kind, each once — one-line test sessions, other sessions another session launched, the rest. A remainder today's brief carries as an item is a marked mention of that item.
- Under the closed row, one trail line from this project's entries of this week, the week from Monday, in earlier trail stores, timed before the range start, each under its own day ("이번 주: 화 … ／ 수 …"); the week's first brief that holds the row's area shows the previous week's ("지난주:").
- The opened row is a paragraph in event order — the user's words that started the work, quoted; its course; the user's later words that turned it, quoted; its results; its remainder — each part only where a record shows it.
- In `rest` mode the section holds the personal area alone: a row or session of another area is neither shown nor counted, and one whose source the user's instructions place in no area, a "미배정" session among them, is withheld and counted in the closing without its contents.
- After the rows of each area, one line lists that area's Linear projects in progress with no recorded session in the range, each with its latest Linear activity (date, and actor where known).

## Page

- The page draws the rows in its timeline (`visual.md` §Timeline). What of a row is no mark there is its piece of work's story, under the area and the remainder its `works` entry gives the fold: the project's full name with its link and kind, its status, the count of its sessions, the trail line, the opened row's paragraph, and its figure.
- The opened row's figure is the project's session tree: an edge means "spawned", drawn from the spawned session's `parent`, else unknown; a node shows its first and last observed events, never a duration; a result attaches to a node only where a record connects them ("작업한 PR #N · 병합 HH:MM"); a launched session whose work was another project's is a dim stub under its parent, counted under its own project. Nodes wrap, with a gloss in `<language>` in the body face, times in monospace, and the session name dimmed.
- A result, a stop ("멈춤") and a session report each carry their own glyph, and their word where the module gives it.

## Saved

- In the saved brief, the section sits between `<!-- morning-brief:recent-work -->` and `<!-- /morning-brief:recent-work -->`.
- `<dir>/<YYYY-MM-DD>.work.json` holds, for each row, its own reference and kind, its name and area; its results as record, time and the wording verified at the owner; and its quotations with their times, each time ISO 8601 with offset. Later runs read it only for trail lines.
