# Setting up Skydive, and when something is wrong

## Prerequisites

On the Mac Skydive runs on:

- Skydive set up once from ChatGPT's sidebar, its permissions granted by the user.
- `ocu`: `npm i -g open-computer-use`, then `ocu doctor` for the Accessibility and Screen Recording the user grants it.
- ChatGPT signed in. Whether Skydive works with ChatGPT closed was not tried.

Node.js 18+ (`brew install node`) where the script runs. On this Mac, Screen Recording for the app Claude runs in, which the screenshots need.

## When something is wrong

- **No Skydive button** → check the account (Pro outside the EEA, the UK and Switzerland, or a ChatGPT Business Premium seat; not Plus or a Business Standard seat) and macOS 26 or later, then Check for Updates in the ChatGPT app's menu, and quit and reopen the app even when it is up to date. The button sits next to the profile at the bottom of the sidebar.
- **The button does nothing** → select it once more; a first launch timed out once.
- **It cannot see or click** → the user turns on Skydive in System Settings > Privacy & Security, under Screen Recording and under Accessibility (named Device Control and Data Access on some versions); where Skydive is not listed, drag its icon from the setup window into the list. Microphone for voice only. Claude does not change these.
- **Too fast to follow** → lower the action speed (one official page calls it Mouse speed) in the ChatGPT app's Settings > Integrations > Skydive. Standing preferences go to Custom instructions on the same page.
