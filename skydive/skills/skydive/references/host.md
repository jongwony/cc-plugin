# A run on the user's own Mac

While Skydive works here, the user takes their hands off or steers it themselves. `SKILL.md` holds, with these in the place of what a guest gives:

- **The word**: the user asks in this conversation for this task to be done by Skydive on this Mac. Where they named only Skydive, and only this Mac has what the task needs, offer it beside doing the task in the background; their choice is the word.
- **What cannot be taken back is told before `open`**: from then on all that shows on this screen goes live to OpenAI, and Skydive has the pointer and the front. Start on their go, given with them at this Mac.
- **Commands**: `--host` on every call in the place of `--ocu`; `screencapture -x <file>`, with a file for each display, for the screenshots. A Skydive that was off takes `open` twice: the first only launches it. No record is read: there is no `task`, and from `submit` on a screenshot tells what one would, as `without-records.md` says.
- **Steering is the user's**: they answer what Skydive asks and correct it on the screen, and once the request is in, Claude follows by screenshots alone. A task they stopped, or a Skydive that no longer runs once it was launched (`pgrep -x Skydive` finds none), is their end of it → step 7. A bar that is gone while it runs → ask them.
- **The end**: `quit`; where it is not confirmed, the user quits it from its Dock icon. This Mac, and what else is open on it, stays as it is.
