# muse-soul

`SOUL.md` is the persona of Muse, choi's external agent. No Claude Code plugin or rule loads it; the `muse` plugin, which sends messages to the Muse app, is separate.

- The live copy is `~/SOUL.md` on the Muse VM. The copy here is its versioned record and can be behind it.
- VM → repository: Muse sends the whole revised file with its sha256 to aiward, choi's resident Claude session, and it is committed here once it matches that hash. This repository is public, so choi decides whether a revision that carries private details is committed.
- Repository → VM: only when choi asks for it in Muse chat, and after choi is shown how the two copies differ.
