# prompt-jump

A band above the prompt that points at one of your previous prompts, and two
keys that jump the fullscreen transcript between your prompts without
opening the ctrl+o transcript view.

## What it does

- **The band** shows `⇡ n/N · <first line of the prompt>`. At the bottom of the
  transcript it is dim and points at your newest prompt, where the first jump
  lands. Anywhere else it is bold and points at the prompt you are reading:
  the one you jumped to while that is on screen, otherwise the one whose
  exchange stands at the top of the screen, however you scrolled there.
- **▾** expands the band into a list of your recent prompts (up to eight; the
  one the band is bold for is highlighted). Click a row to jump to it; **▴**
  collapses it.
- **opt+{** jumps to the previous prompt; **opt+}** to the next one. Past the
  newest prompt, opt+} returns the transcript to the bottom; from the focused
  band (after a click on ▾ or a row) it stops at the newest prompt.
- In an agent's transcript (opened from the tasks list) the band steps aside.

The list comes from the session itself, so in a resumed session the keys reach
the prompts from before it was closed. `/clear`, `/resume`, `/branch` and
`/rewind` read it again, and so does a turn you stop.

Only your own prompts count: typed at the terminal, sent through Remote
Control or by an SDK host, a skill's `/command` included. Task notifications,
messages from other agents or sessions, channels, plugins, scheduled triggers
and commands that never reach the model (`/cost`, `!ls`) are left out.

## Where it falls short

What the session tells a mod of rows that came before it is less than what it
says as rows arrive, so in a resumed session:

- a prompt you sent while Claude was working on the one before is not listed
  (ctrl+o's `{` does stop there);
- prompts from before the last compaction are not listed (compacting while the
  session is open keeps them): scrolled up there, the band stays on the first
  prompt it lists;
- a message from a plugin or a scheduled trigger may be listed, and a prompt you
  began with one of Claude Code's own tags (`<channel>`) left out, until its row
  has been on screen once (for good in a session so old that it does not record
  who sent a message);
- at most the newest 4096 messages are read.

In any session, Claude Code does not say which rows a far scroll took off the
screen, so the band asks again once the scroll stops. For that moment, a
fraction of a second, it can name another prompt, and a key goes from there.

## Requirements

- Claude Code with function hooks (mods).
- The fullscreen layout (`"tui": "fullscreen"`). In the main-screen layout the
  transcript lives in the terminal's scrollback, which Claude Code does not
  scroll, so there the band draws nothing and opt+{ / opt+} pass through.
- A terminal that sends Option as Meta. opt+{ arrives as meta+shift+[ (Rex)
  or meta+{; a terminal that turns opt+{ into a typed character (`“`) never
  reaches the mod.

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
