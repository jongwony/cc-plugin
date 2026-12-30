---
name: codex-capture
description: Take, annotate and edit screenshots and demo videos of native app windows, displays or browser pages through the Capture plugin installed in Codex (its Cirro recorder). Use when the user asks for a screenshot or demo video, a before-and-after of a UI change, a demo plan or shot list, or Cirro setup and troubleshooting.
---

# Codex Capture

Prerequisite: Codex with its Capture plugin installed (`codex plugin add capture@openai-curated-remote`; it lands under `$CODEX_HOME`, default `~/.codex`).

- **Resolve the install at the start of each invocation**: `sh "${CLAUDE_SKILL_DIR}/resolve.sh"` prints the newest complete install's root; call it `CAPTURE_ROOT`. A Codex update adds a new version directory, so never carry a root over from an earlier invocation or write a version into anything. A non-zero exit means no install was found: report its message and stop.
- **Pick the Capture skill**: read the frontmatter of each `$CAPTURE_ROOT/skills/*/SKILL.md`, take the one whose description fits the request, read that file in full, and follow it as written.
- **Links**: a relative link in a Capture file resolves against the directory of the file that holds it. The placeholder `/absolute/path/to/cirro-setup/` stands for `$CAPTURE_ROOT/skills/cirro-setup/`, and `/absolute/path/to/capture/` for `$CAPTURE_ROOT/`.
- Leave everything under the Codex home unchanged.
