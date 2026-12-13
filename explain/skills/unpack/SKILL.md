---
name: unpack
description: "Unpack the labels in a session's state so the reader follows it without looking anything up: a one-line recap of what was done and what comes next with every label replaced by what it stands for, or named labels laid out. Use when the user returns to a session or reads a report and cannot follow a label, a bare number or a coined term in it, asks to unfold (펼치다) one, or wants a label-free recap."
argument-hint: "[session-id] [label…]"
---

# Unpack

A label is a token in the session's text whose meaning lives off the reader's screen: a marker coined for an option or an item, a bare number or letter pointing back at something said earlier, a term or notation coined along the way, jargon, an identifier standing in for its title. Whoever coined it — Claude, another agent, an external system, the user — unpacking replaces it with what it stands for, in full nouns.

## Invocation

- `/unpack` → a recap of the current session.
- `/unpack <session-id> [label…]` → a recap of another session, or the named labels in it, read only; read `references/another-session.md` first.
- `/unpack <label…>` → the named labels in the current session: one, several, or a range ("U1-U4", "3, 4").
- The first argument is a session id when it is a full session UUID or exactly eight hexadecimal characters (the form of the job id `claude attach` takes); `references/another-session.md` carries how it is matched and what a miss returns. Every other argument is a label, resolved in the session the first argument names, or in the current session where it names none.

## Recap

- The first line names what was done, who acts next and on what — or, where the record shows none, that it shows none — and, where a decision is pending, who decides it. It reads alone: no label remains in it beyond what §What stays keeps.
- Where "next" holds more than that line carries, a list follows, one line per item:
  - a pending decision: what it decides, the state or consequence that separates its alternatives, the alternatives, and any recommendation already made. It takes a second line only where one line would lose what separates the alternatives.
  - an owed act, an unanswered question, or a finding: what it is, in full nouns.
- A decision made after its label appeared goes into "done"; the work that decision still leaves owed stays in "next".
- Unpack what the line and its next step need, and stop there.

## A named label

- Resolve it where the record gives it its meaning: the question or enumeration a marker belongs to, or the passage that introduced or defined a term.
- Lay it out in two or three lines: what it points to, its current state, and — for a pending decision — the alternatives still open and any recommendation already made.

## What stays

- A stable external identifier (a pull request number, an issue key) stays, with its title or subject beside it — what that pull request or issue does, not only its kind.
- A term stays as written where the user's own use of it in the session shows they hold its meaning; the user is the person running this skill, and a user turn an agent wrote — a brief, a relayed message — shows no one holds it. A term the user quoted in order to ask about it, and a marker coined in the session, are always unpacked.

## Reading the record

- Read the record and answer from it. Where the conversation was compacted, read the transcript the summary points to for the turns behind it.
- Where the record holds several accounts of one referent, follow the latest one it supports.
- Where it leaves several referents for one label, in a recap or a named label alike, name each candidate in full and ask which one is meant; recency does not choose.
- A recommendation is carried as it was made, marked whose it is and kept apart from any it superseded; unpacking adds no recommendation of its own.
- A label whose referent the record does not hold is reported as not found, with where it likely lives.

## Bounds

- One turn, read-only: it writes no file, record, chart or session.
- A recap across several sessions at once is outside this skill. Explaining a concept, a system or a pull request from scratch belongs to the sibling `explain` and `explain-pr` skills.
