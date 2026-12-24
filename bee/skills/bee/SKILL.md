---
name: bee
description: Read the user's Bee wearable data — conversations and their transcripts, daily summaries, facts, todos, journals, insights, locations, photos — through the `bee` CLI. Use when the user asks about what their Bee recorded, wants it as context for a task, or asks to change a Bee fact or todo.
---

# Bee

## Prerequisites

- The Bee CLI: `npm install -g @beeai/cli`. npm may warn that its postinstall script is not covered by allow-scripts; that script only marks the bundled binary executable, and `bee version` printing a version confirms the install works. The commands here were checked against 0.9.0; where a later version's `--help` differs, `--help` governs.
- On the user's phone, the latest Bee app with Developer Mode on (Settings → tap the app version 5 times).

## Login

- Read `bee status` first. `Verified as <name>` means logged in; `Not logged in.` means log in.
- Run `bee login` in the background: it prints an authentication link (`https://bee.computer/connect#…`) and polls for approval for about 5 minutes. `bee login --no-wait` prints the link and exits; once the user approves, a re-run of `bee login` resumes the same unexpired request and finishes it, and `bee status` confirms.
- Only the account owner approves: hand the user the link, to open it or scan its QR code with the Bee app.
- `Login timed out. Please try again.` or `Pairing request expired. Please try again.` → start a new `bee login`; the old link is dead.
- The app opens but shows no confirmation → have the user update the Bee app and turn on Developer Mode, then open the link again. This is the likely cause, not a verified one.

## Reading

Add `--json` for structured output; `--since` and `--until` take epoch milliseconds.

- A result covers only what the command selected. Before an answer rests on a count, an absence or when something happened, say which span was read; page with `--cursor <cursor>` from the previous result where more is needed.
- Finding what was said:
  1. Read the window the request names, or else today and yesterday, ten at a time: `bee conversations list --limit 10 --json` lists each conversation with its time, `state` and `summary`. Pick the ones that match the user's intent by their summaries, and one without a summary by its time and `state`. A conversation that began before the window can hold speech inside it when it ended after the window began or has not ended yet.
  2. Answer from the utterances of each picked conversation (`bee conversations transcript <id>`, which leaves out the place it was recorded), not from a summary. A conversation is readable in any `state`: read one not yet completed as it stands, without waiting for it or asking the user to process it. It may carry provisional wording: say so when quoting it. Utterances can come back out of time order: put them in `spoken_at` order (`--json`) before reading.
     - `CAPTURING` does not establish that recording is going on. Bee closes a conversation about 6 minutes after its last utterance, but one whose recording was cut off before that can stay `CAPTURING` until recording resumes: where the last utterance is more than 10 minutes old, take the recording as stopped.
     - Recording that resumes in a conversation left open adds to it, so one conversation can hold separate occasions: where a long gap parts the utterances, read each side as its own occasion, timed by its own utterances.
  3. Take the next page while the request is not yet answered, and say which span was read. Nothing matches → ask the user for a window, then read earlier time.
- Utterances are a speech-recognition transcript and can misrecognize words: quote one only where the surrounding utterances support its wording, and as the transcript's.
- An unconfirmed fact (`confirmed` false: `bee facts list` returns confirmed facts only, `--unconfirmed` the others) is not the user's word: where an answer or an act rests on one, say that it is unconfirmed.

| Need | Command |
|---|---|
| What happened lately, across kinds | `bee activity`, `bee now` (recent conversations with utterances), `bee changed` |
| Today | `bee today --context` (wearable context; its output also carries the calendar-and-email brief); without `--context`, calendar and email only |
| Conversations | `bee conversations list`, `get <id>`, `transcript <id>`, `related <id>` |
| Events as they happen | `bee stream --json --types <types>` (`update-conversation` among them); what is sent while it is disconnected is lost |
| A day's summary | `bee daily find <YYYY-MM-DD>`, `bee daily list`, `get <id>` |
| Find something said | `bee search --query <text>` (keyword; `--filter`, `--sort`, `--since`/`--until`), `--neural` for semantic search over conversations |
| Facts about the user | `bee facts list`, `search --query <text>`, `get <id>` |
| Todos | `bee todos list`, `get <id>`, `suggestions` |
| Journals, insights | `bee journals list/search/get`, `bee insights list/get` |
| Where the user was | `bee locations current`, `recent [--from <date>] [--to <date>]`, `clusters` |
| Photos | `bee photos list [--date YYYY-MM-DD]`, `get <id> --output <path>`, a new path outside any repository (it overwrites) |
| Which external services accessed Bee data | `bee external-access list` |

## Writing

- `bee facts create/update/confirm/delete` and `bee todos create/update/complete/delete/accept-suggestion/dismiss-suggestion` change the user's Bee data: run one only on the user's request for that change.
- Having Bee process a `CAPTURING` conversation now, which writes its summary, has no CLI command or developer API route: it is the `Process now` button on that conversation in the Bee app, the Mac app (`com.bee.desktop`) included. Press it only on the user's request; `state` reads `COMPLETED` once the summary is there, about a minute later.

## Privacy

- Bee data is the user's private record: read only what the task needs, and keep it out of anything the task does not publish.
- `bee sync` writes facts, todos, daily summaries, conversations and insights to markdown files (default `./bee-sync`): run it only when the user asks for an export, with `--output` a new directory outside any repository, or an earlier export's directory where the user asks to update that export.

## MCP instead of the CLI

- In Claude Code the CLI through Bash covers reading and writing. Claude Desktop, which has no shell, needs the MCP connector: `bee mcp connect claude`, checked with `bee mcp status` and removed with `bee mcp disconnect <client>`. For Claude Desktop both see only the generated install package: the installed connector is confirmed and removed in Claude Desktop's settings.
