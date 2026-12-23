# prompt-jump

A band above the prompt that points at one of your previous prompts, two keys
that jump the fullscreen transcript between your prompts without opening the
ctrl+o transcript view, and a window that finds one of them by its words.

## What it does

- **The band** shows `jump ⌥j ▸ ⇡ n/N · <first line of the prompt>`. At the bottom of the
  transcript it is dim and points at your newest prompt, where the first jump
  lands. Anywhere else it is bold and points at the prompt you are reading:
  the one you jumped to while that is on screen, otherwise the one whose
  exchange stands at the top of the screen, however you scrolled there.
- **opt+j** opens the prompts window and closes it, and so does a click on
  `jump ⌥j ▸` (`▾` while it is open); **`/prompts`** opens it.
- **opt+{** jumps to the previous prompt; **opt+}** to the next one. Past the
  newest prompt, opt+} returns the transcript to the bottom; from the focused
  band (after a click on it) and from the window it stops at the newest prompt.
- In an agent's transcript (opened from the tasks list) the band steps aside.

### The prompts window

It stands beside the transcript, or above the prompt where the terminal is
narrower than 110 columns, and lists your prompts of the session. Where you have
set the width of Claude Code's side pane yourself, it takes that width.

- **Type** to filter. A prompt is listed when it holds every word you typed, in
  any case, on any of its lines; its row shows a word that does, from the middle
  of a long line where it has to.
- **The chosen prompt** stands on a background with the start of Claude's reply,
  its age and its place among all your prompts (`11/40`). It follows the prompt
  the band points at until you move it with **↑ ↓**, the keys or the buttons,
  which leave the transcript where it is, and does so again from your next jump:
  a prompt you pick, opt+{ or opt+}, the one back to the bottom included.
  Scrolling by hand leaves the choice where you moved it, and so does typing on
  while that prompt still matches.
- **Enter**, or a click on a row, scrolls the transcript to that prompt. The
  window stays open with your filter in it.
- **The ticks** at the side are your prompts in order, the first and the last of
  them numbered: the chosen one is long, the ones the filter leaves out are short.
- **Esc**, **✕** or **opt+j** closes it, and so does going over to another
  conversation (`/clear`, `/resume`, `/branch`). opt+{ and opt+} work in it as
  well.

The window takes the keyboard when it opens, but not over a draft in the prompt,
nor where you last clicked the band beside its toggle. While the prompt has it,
a click on a row jumps and leaves the cursor in the prompt; a click in the
window's field brings it there. Beside an agent's transcript it still lists the
main conversation's prompts, and jumps to them once you are back there.

### What counts as a prompt

The list comes from the session itself, so in a resumed session the keys reach
the prompts from before it was closed. `/clear`, `/resume`, `/branch` and
`/rewind` read it again, and so does a turn you stop.

Only your own prompts count: typed at the terminal, sent through Remote
Control or by an SDK host, a skill's `/command` included. Task notifications,
messages from other agents or sessions, channels, plugins, scheduled triggers
and commands that never reach the model (`/cost`, `!ls`) are left out.

## Where it falls short

What the session tells a mod of rows that came before it is less than what it
says as rows arrive. So in a resumed session, until the window is opened once:

- a prompt you sent while Claude was working on the one before is not listed
  (ctrl+o's `{` does stop there);
- prompts from before the last compaction are not listed (compacting while the
  session is open keeps them): scrolled up there, the band stays on the first
  prompt it lists, and where none came after the compaction there is no band,
  and `/prompts` opens the window;
- no prompt has an age.

The window's first opening reads these from the session's transcript file, its
newest 256 MiB, and the band and the keys have them from then on, until you go
over to another conversation. The file is Claude Code's own and its form can
change: where it does not read as expected, the list stays as it was.

Prompts summed up with `/rewind`'s "Summarize from here" leave the transcript,
and ctrl+o has them no more: a resumed session does not list them. In the
session where that was done they stay listed, and a jump to one says that the
transcript does not show it.

Whether the window was opened or not:

- a message from a plugin or a scheduled trigger may be listed, and a prompt you
  began with one of Claude Code's own tags (`<channel>`) left out, until its row
  has been on screen once (for good in a session so old that it does not record
  who sent a message);
- of the session itself at most the newest 4096 messages are read.

In any session, Claude Code does not say which rows a far scroll took off the
screen, so the band asks again once the scroll stops. For that moment, a
fraction of a second, it can name another prompt, and a key goes from there.

## Requirements

- Claude Code with function hooks (mods).
- The fullscreen layout (`"tui": "fullscreen"`). In the main-screen layout the
  transcript lives in the terminal's scrollback, which Claude Code does not
  scroll, so there the band draws nothing and opt+{ / opt+} / opt+j pass
  through.
- A terminal that sends Option as Meta. opt+j arrives as meta+j, opt+{ as
  meta+shift+[ (Rex) or meta+{; a terminal that turns them into typed
  characters (`∆`, `“`) never reaches the mod.

## Install

```bash
claude plugin install prompt-jump@cc-plugin
```

## Develop

```bash
claude plugin validate prompt-jump
claude plugin test prompt-jump
claude --plugin-dir prompt-jump   # try it in a fullscreen session
```
