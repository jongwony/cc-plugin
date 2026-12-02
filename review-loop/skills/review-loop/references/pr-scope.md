# PR Scope and Landing

Load for PR scope before the first review; prepare landing before the first repair and
consult again when repairs change head. Use the host's repository/GitHub tools; `gh` below
is an example binding.

1. Resolve the explicit PR, or detect the current branch's PR with `gh pr view`. Capture
   `headRefOid`, `baseRefName`, the resolved merge-base used by the diff, changed paths, and
   diff statistics. Materialize the revisions locally.
2. Review from a checkout of that PR head; fetching the commit alone does not update the
   files a reviewer reads. If local `HEAD` differs, reconcile in a suitable
   checkout/worktree or report the mismatch and stop. Preserve unrelated local work;
   overlapping dirt is stowed or adopted before PR review, and a clean worktree keeps local
   content out of a committed-tree pointer.
3. If the base branch is itself a PR, fetch its current head and test whether the captured
   cut remains its ancestor; a rewrite may break that relation. On a broken relation,
   present the cut, lower PR head, and intervening changes and stop for recovery direction.
4. Before the first repair, resolve any pending landing under Phase 0 and prepare it;
   read-only review proceeds from the PR checkout meanwhile. `head` appends repairs to the
   reviewed head; `stacked` cuts a layer from it. With GitHub stacks, check the
   `github/gh-stack` extension and resolve existing ordered membership and the bottom base
   first; report a missing capability rather than claiming a link.
5. For a stacked layer on GitHub stacks, after the first committed repair and before
   re-review, link it following `gh stack link --help` so existing members and a
   non-default bottom base are preserved, then verify the resulting PR bases and stack
   membership; a base chain alone does not establish linkage.
6. Before re-review, resolve the selected destination's new local head; on a stack, that is
   the layer's head, since the lower PR's `headRefOid` omits the repairs.

The resulting verdict covers the reviewed range, the repair layer included when stacked. A
later invocation on the upper PR resolves its own incremental base. The repair layer records
its relationship to the reviewed PR and declares no closing issues of its own; exit recording
follows the work's issue links as [exit handover](exit-handover.md) says.
