# muse-soul

`SOUL.md` is the persona of Muse, choi's external agent, kept here so its revisions are versioned. It is written for Muse and no Claude Code plugin or rule loads it; the `muse` plugin, which sends messages to the Muse app, is separate.

- The live copy is `~/SOUL.md` on the Muse VM. The copy here is the versioned record.
- VM → repository: Muse sends the revised file as a packet, and it is committed here byte for byte. This repository is public, so a revision that carries private details is not committed: Muse is told, and the copy here stays at the earlier revision.
- Repository → VM: only when choi asks for it in Muse chat.
