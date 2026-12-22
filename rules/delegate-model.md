# Delegate model

- **A delegate's model and effort are judged at each delegation from the accumulated context and choi's words.** Effort stays `high` unless the work's complexity is plainly visible and that reading is held with high confidence; only then is it raised or lowered, and never below `medium`. A review loop runs each source at an effort judged from the change's size and risk — `high` where that cannot be told or is ambiguous. A Claude delegate runs on Fable or Opus. An agent whose definition pins its own model keeps it.
- **These cases show the pattern so far, drawn from the calls choi made; they do not fix it:**
  - gathering context, reading session history, or editing an artifact in a fresh context → Opus 5.6; a rehearsal → Opus 5.6 at `high`;
  - a consult, a review, or a check that a proposal, a status quo or a result converges with an independent reading → Codex, its model taken from codex-plus `skills/codex/references/run-brief.md` §Choosing the model, effort and tier; a review loop runs it beside Claude's code review;
  - a run that drives a native app or a browser through computer use — a UI verified on the web or in an app → Codex, with its model, service tier and effort all taken from codex-plus `skills/codex/references/run-brief.md` §Choosing the model, effort and tier; the `high` effort default of the first bullet does not govern this case;
  - any other E2E check — a smoke test of a plugin or skill after install, generation examples for dogfooding → Codex, wherever it can reach the target, with its model, service tier and effort all taken from the same run-brief.md section; the first bullet's `high` default does not govern this case either;
  - a single question sent to a person → no cross-model check;
  - prose cleanup, or drafting a message for a person → Gemini on `gemini-4-argon`;
  - video or other media understanding → Gemini: a local file (a URL Claude downloads first) → `agy` (agy-plus skill `skills/agy/references/vendor-boundary.md`); a URL without download, fps / clip control, or a timestamped transcript → the Gemini API (`google:video-understanding`), in the cloud.
- **Where a session judges a second look at its work in progress useful, it asks the session that orchestrates it, by message.** Where none does, a consequential decision goes to `/delphi`, and the session may also call `codex-plus` or `agy-plus` directly.
