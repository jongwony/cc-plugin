# Buttons

Read from step 0 on where `<buttons>` is set (`SKILL.md` §Settings), by the `morning-brief:refresh-brief` skill where its §Settings says, and by the day session for §The day session. The page's buttons hand an item to the receiver — whatever agent of the user's reads the connector's messages — or tell it that the item is over. The user's press is the only thing that does either; the run presses nothing.

## Which items

An item under To-dos, Push forward or Open, not today may carry buttons; nothing else in the brief does.

- **start** — the item offers a next step this assistant can carry out from the item's records. That step is what the press hands over: it is written as the work to do and where it ends, it stands visible beside the button, and the page and the saved brief give it in the same words.
- **session** — a session already has the item and has not finished what it was given of it: one `claude agents --json --all` lists, under each account the user's instructions name, whose name holds the item's id whole, that `sessions/…` (§Message and documents) names for it, or that holds it by the reading `selection.md` §Promise items gives. The item then has the button that opens that session in place of **start**.
- **end** — the item has one of the two above, or its records show it as over or stale: a closable project, a line whose decision is put as a question. What shows it stands beside the item.

Every such item has an id: at most 48 lowercase ASCII letters, digits and hyphens, unique in the brief, in general words that tell which work it is. The id leaves through the connector and is kept there, so it holds no name of a person or a customer, no amount, and nothing its source restricts. The same work keeps the id an earlier brief gave it, and no other work takes it. It is also the item's `data-item`.

## What was pressed

At step 0, and again just before step 6 publishes, since the page before it takes presses until then, read `presses` and `sessions`, every page of each, in the database of the page at `<dir>/artifact-url`, through the artifact tool.

What speaks for an item is its documents of the latest date that has any, where that is the date of its area's baseline (`selection.md` §Continuity) or later, or where they answer its last press with `ended`, whatever their date: no later brief carries that item. The first of these that holds is what the brief says of it:

- **Not done, or not answered** — the press has no answer yet (§Message and documents), or the answer holds `reason`: the item says so, with the reason as the receiver's words, and is offered again, as §Which items gives it now.
- **Ended** — the answer holds `ended`, the user's report that the item is over, weighed as a tick is (`selection.md` §Continuity), and nothing in its record since the press speaks against it: the item has no place.
- **Taken** — the answer names a session: the item stands as that session and the item's records show it now.
- **Deferred** — the item's line in the baseline (§The saved brief) holds a `since` before today, neither collection holds a document for the item of that date or later, no session has it, and it is offered again today. The item says that it is deferred, and since that date. An item with a due date in its records is never called deferred; it says its date.

Where the database could not be read, no item is newly called deferred, a date already carried stays, and the closing says what was not read.

## Rex address

Where `<rex address>` is set, a session that a button opens can have an address of its own in Rex, and on a desktop the button goes straight to it.

- It is asked for by whoever writes that session, at that moment: this run for each `session` of the record, right before step 6 publishes; a refresh at its merge; the day session with its answer. It runs `<rex address> <full session id>`, outside any sandbox and for 10 seconds at most. Where the command succeeds and prints one line that begins with `rex://session/`, that line is `rex` beside the session id. Any other outcome, such as a session that is not running, leaves `rex` out, and the button goes to `<session link>`.
- It is asked for no other session the page links: each address keeps a Rex session standing, and the program that makes them ends the oldest past its limit, those others still use included.
- It can end before the day does, and Rex then shows its own list without a word. So beside a button with `rex` the module draws a link to `<session link>`, under the label `list`. A phone or tablet takes no `rex`.

## The saved brief

Directly after each item with buttons, on a line of its own indented with the item's body: `<!-- morning-brief:item id="<id>" since="<YYYY-MM-DD>" -->`. `since` is there only where the page shows **start**, so not where a session has the item: the date of the first brief in the unbroken run that offered it without a press, today's where the run starts over. The line is in the saved file alone, never in the reply, and once there for an id: a checkpoint a rerun keeps as superseded loses its lines. The receiver finds the item by this line and takes the work from the item's text.

## The page

- The record holds `buttons`: `date`, the brief's day; `connector` and `tool`, the two values of `<buttons>`; `rex`, true where `<rex address>` is set and false otherwise, the module using an address only where it is true; `labels`, the module's own English ones put into `<language>`, every key and every `{…}` kept; and `items`, mapping each id to `{start, end, session, rex, n}` — two booleans, `start` true also where a session has the item and it still offers a step, since the module draws that button only while no session has the item; the full session id where one has it; that session's `rex` where §Rex address gives one; and the `n` of the item's `sessions/…` answer for the brief's day, as the run that writes the record last read it, where there was one: an answer with a higher `n` is later than the record, and its `rex`, or its having none, stands over the record's.
- `assets/item-buttons.js`, beside `references/`, draws the buttons, sends the message and follows the answers. It is copied and compared as `visual.md` §Sections says of the weather card's module. The renderer puts one empty `<div data-buttons="<id>"></div>` in each item outside any fold, after the step it hands over, and one empty `<p data-buttons-note></p>` under the index line, and calls `itemButtons(record)` once they are in the page. It draws no press or answer of its own.
- The root's `data-brief-contract` also holds `buttons`.
- The page declares, beside `assets` and no later than the publish that first uses them, `db` as `{}` and `mcp` as `{servers: [{server: "<connector>", tools: ["<tool>"]}]}`. Every publish of the page — this run's, a refresh's, the day session's edit — leaves the declaration as it stands, and sends it whole where the host's publish would otherwise drop it: the user's permission for the connector is tied to it. Only a changed setting changes it. After publishing, read it back.
- Where the host offers the page no `db` or no `mcp`, or no page goes out, the brief has no buttons and no line of §The saved brief, and the closing says so.

## Message and documents

The receiver relies on these; a change to them is a change on both sides.

- The page calls the tool with `text`, exactly these four keys in this order as `JSON.stringify` writes them, `{"brief":"<YYYY-MM-DD>","item":"<id>","button":"start" or "end","n":<n>}`, and `id`, `brief-<YYYY-MM-DD>-<id>-<button>-<n>`, under which the connector takes a repeated message once. Nothing else of the item goes out.
- `n` is one count for an item and a day, shared by both buttons, and one `n` names one press of one button: 1 at the first press, and at each press after the last one has its answer, one more than the higher `n` of the two documents. A press repeated before its answer keeps its `n`; the other button, pressed after a press whose receipt never came back, takes one more.
- `presses/<YYYY-MM-DD>_<id>` — `{button, n, pressedAt}`, written by the page once the connector has taken the message.
- `sessions/<YYYY-MM-DD>_<id>` — the receiver's answer, with the press's `button` and `n`: `sessionId`, a full session id, where a session has the item; `ended: true`; or `reason`, one line for the user, with `sessionId` where a session still has the item. Beside a `sessionId`, `rex` may hold the `rex://session/…` address that opens that session in Rex. The day session writes it too: with `n` 0 where no document exists, and over an answer that names no session that still has the item, where no press waits, with one more than that answer's `n`.
- An answer is a press's where it has that press's `button` and `n`, or a higher `n`. Until its last press has one, the page waits; otherwise the answer stands, with or without a press.
- A press allows that step or that end, and nothing the user's instructions have a session ask about first.
- A session opened for an item, by the receiver or by the day session, carries the item's id in its name.

## Refresh

- The merge writes `<buttons>`, and `rex` where the record's `buttons` holds it, into the record in place of the values there, and the publish treats the page's declaration as §The page says. With `<buttons>` empty it takes `buttons` out of the record, and after publishing `mcp` and `db` out of the page's declaration. On a page whose `data-brief-contract` or record does not hold `buttons`, it adds none, leaves the declaration alone, and the closing says once that the next morning's page draws them.
- The two collections are read as in §What was pressed, for today: **Ended** there is the user's report of the item's standing, and each item's `session` is read again as §Which items reads it, with its `rex` asked for again where the record's `buttons` holds `rex`; where it holds none and `<rex address>` is set, the closing says once that the buttons of the next morning's page open in Rex.
- An item where `recedes` holds loses its buttons, and one whose offered step the page rewords loses **start**. Where the page draws buttons, an arrival with a next step to offer gets an id and buttons, and its entry in the checkpoint block holds that step and the line of §The saved brief.

## The day session

Before it gives an item with a `morning-brief:item` line to a session, the day session reads that item's two documents for the brief's day, and whether a session has the item, as §Which items reads it.

- A session has it, or a press still waits for its answer: the item is taken. It goes on with that session, or waits for the answer.
- The answer holds `ended`: the item is over, and goes to a session only where the user asks for it again.
- Otherwise it opens the session, its name as §Message and documents says, and then reads the two documents again. Where a press now waits, it writes nothing until that press has its answer; the session just opened may work meanwhile. Where the answer has changed since, to `ended` or to another session that has the item, the item stands as that answer says, and the session just opened is closed. Otherwise, unless the answer already names that session, it writes `sessions/<YYYY-MM-DD>_<id>` as `{button: "start", n, sessionId}`, with `rex` where §Rex address gives one, `n` as §Message and documents gives it, only where that document is still as it last read it.
