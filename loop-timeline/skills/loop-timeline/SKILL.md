---
name: loop-timeline
description: "Gives a standing loop — a session that keeps finding, fixing or carrying pieces of work over days — one private timeline page: each piece of work a mark, time across, how much the user needs to know upwards. Use when the user asks such a loop for a timeline or to see its work at a glance (\"타임라인으로 보여줘\", \"루프가 한 일 한눈에\"), when a loop's brief calls for one, and each time a loop that has this page has something new to put on it."
---

# Loop Timeline — a standing loop's work at a glance

The page is a fixed template (`assets/timeline.html`) that holds no data. It
reads its own database, and the loop's session writes one document per piece of
work there. An open page shows a write at once; the page itself is published
again only when the template changes.

## Dependency

An artifact tool whose pages can keep a database: the `claude-artifacts` tools
(`publish_files`, `declare_capabilities`, `db_write`, `db_list`), or the
built-in Artifact tool with its `db` capability (`write_db`, `read_db`). Where
the session has neither, say so and open no page.

## Open the page, once per loop

1. Publish `assets/timeline.html` as the `index.html` of a new artifact, titled
   for the loop. Where the tool refuses the plugin's folder, publish a copy
   from a new folder under the job's temporary folder or the working folder.
2. Declare `{"db": {"rules": [{"path": "", "read": "view", "write": "admin"}]}}`
   on it.
3. Write `loop/about` and one `items/<id>` for each piece of work the picture's
   period reaches, up to 50 in one call.
4. Record the page's link and slug where the loop keeps its own state, so the
   session finds them after a compaction, and give the user the link.

## The data

`loop/about`
- `title` — the heading.
- `hours` — how far back the picture reaches; 24 where absent. Set it to the
  stretch the user looks back over in one visit; a longer one stacks the marks
  up at its right edge.
- `note` — what this loop's `done` stands for, in a sentence, and anything else
  a reader needs to read the times right.

`items/<id>` — one piece of work, under an id that never changes and holds no
`/`
- `mark` — the label on the picture, five characters or fewer; the id where
  absent.
- `what` — what it changes for the user, in one plain clause.
- `level` — `high`, `normal` or `low`; `why` — for `high`, the one sentence the
  user needs.
- `link` — an `https` address where the work is recorded.
- `state` — where it stands now, in a few words.
- `waits` — `{"since": <time>, "text": <what waits on the user>}`, only while
  it waits. It puts the item on `high` and keeps it open by itself, a done one
  included.
- `done` — `{"t": <time>, "text": <what happened>}`; absent while it is open.
  The mark stands at this time, and an open item's at now.
- `facts` — `{<time>: <what happened>}`, one text per time: two facts of the
  same second go in one text. `done` is added to the list by the page. A key
  that is not a time shows as a fact whose time is unknown.

Times are ISO 8601 with an offset. The page's own words and its clock are
Korean; write the text fields to match.

## Put something new on it

Write when a fact arrives that the user would see on the page, in the turn that
records it in the loop's own state:

```json
{"op": "merge", "path": "items/12", "ifVersion": 3,
 "data": {"state": "지켜보는 중", "done": {"t": "2030-01-02T10:42:00+09:00", "text": "설치"}}}
```

- A `merge` carries only what changed: `facts` gains the keys given and keeps
  the rest. `{"__delete__": true}` as a value removes that key, which is how
  `waits` ends and a wrong fact goes.
- `ifVersion` is the number the last write of that document returned. Where it
  is not at hand, or the write is refused, read the document or list `items`,
  then write. A new document takes none.
- Several items that changed together go in one call.

## What the page says

- **One mark is one piece of work the user would name**, such as a pull request
  or a problem fixed. A check that found nothing, and the loop's own running,
  are not marks.
- **Facts only: what happened, when, and how it stands**, each read from its
  source. Options, recommendations and plans stay in the session, where the
  user answers; the page takes no input.
- **`done` is when the work took effect for the user**, on the loop's own
  definition of taking effect, written in `note`. What the loop still watches
  after that is `state`.
- **The level answers how much the user needs to know, by what the work did and
  how it stands now**, not by its size or effort. `high`: it went wrong, or a
  user who did not know it would misread what they see or act differently.
  `normal`: they meet the difference in use. `low`: only the inside changed.
  Lower a level, and remove its `why`, when its reason has passed. Where the
  user corrects a level, that correction governs the loop's later ones.

## When the template changes

Publish the installed `assets/timeline.html` over the page's `index.html` at
the same slug. The data stays. Read the declaration back, and declare it again
where the publish dropped it.
