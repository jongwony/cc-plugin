# prompt-jump

A band above the prompt that points at one of your previous prompts, and two
keys that jump the fullscreen transcript between your prompts without
opening the ctrl+o transcript view.

## What it does

- **The band** shows `⇡ n/N · <first line of the prompt>`. While the view is
  live at the bottom it is dim and points at your newest prompt — where the
  first jump lands. After a jump it is bold and points at the prompt it
  jumped to; scrolling back to the bottom returns it to live.
- **▾** expands the band into a list of your recent prompts (up to eight; the
  cursor row highlighted). Click a row to jump to it; **▴** collapses it.
- **opt+{** jumps to the previous prompt; **opt+}** to the next one. Past the
  newest prompt, opt+} returns the transcript to the bottom; from the focused
  band (after a click on ▾ or a row) it stops at the newest prompt.
- Submitting a new prompt returns the band to live. So does a new
  conversation (`/clear`, `/resume`, `/branch`, `/rewind`), which also starts
  the list again.
- In an agent's transcript (opened from the tasks list) the band steps aside.

Only your own prompts count — the ones typed at the terminal, sent through
Remote Control or by an SDK host. Task notifications, messages from other
agents or sessions, channels, plugins and scheduled triggers are left out.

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
