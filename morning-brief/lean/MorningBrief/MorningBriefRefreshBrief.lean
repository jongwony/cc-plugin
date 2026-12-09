import SkillContract.MorningBriefRefreshBrief

/-! The guarantees the morning-brief `refresh-brief` contract makes, each stated and proved here
    against `SkillContract.MorningBriefRefreshBrief`, which extract.sh generates from the SKILL.md
    Lean block. -/

namespace MorningBriefRefreshBrief

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptyContext : Nonempty (type_of% @Context) := ⟨Unit⟩
instance instNonemptyItem : Nonempty (type_of% @Item) := ⟨Unit⟩
instance instNonemptyArrival : Nonempty (type_of% @arrival) := ⟨fun _ _ => .morning⟩
instance instNonemptyStanding : Nonempty (type_of% @standing) := ⟨fun _ _ => .unchanged⟩
instance instNonemptyArrivals : Nonempty (type_of% @arrivals) := ⟨fun _ => []⟩
instance instNonemptyChecked : Nonempty (type_of% @checked) := ⟨fun _ _ => false⟩
instance instNonemptyMisleads : Nonempty (type_of% @misleads) := ⟨fun _ _ => false⟩

/-- Before today's brief exists, or without the user's request, a refresh only declines. -/
theorem refresh_declines {o : Observed} (h : o.briefSaved = false ∨ o.requested = false) :
    refresh o = [.decline] := by
  rcases h with h | h <;> simp [refresh, h]

/-- A refresh writes today's file — appends a checkpoint — only when today's brief exists and
    the user asked for the refresh. -/
theorem checkpoint_needs_brief_and_request {o : Observed} (h : Act.appendCheckpoint ∈ refresh o) :
    o.briefSaved = true ∧ o.requested = true := by
  cases hb : o.briefSaved <;> cases hr : o.requested <;> simp_all [refresh]

/-- A refresh publishes the page only where the page can take it, and only after the self-check
    has run on what goes out. -/
theorem publish_after_self_check {o : Observed} (h : Act.publish ∈ refresh o) :
    o.pageable = true ∧ ∃ pre post, refresh o = pre ++ .selfCheck :: post ∧ Act.publish ∈ post := by
  cases hb : o.briefSaved <;> cases hr : o.requested <;> cases hp : o.pageable <;>
    simp_all [refresh]
  exact ⟨[.reread, .checkArrivals, .updateRecord, .redraw], [.publish, .appendCheckpoint, .reply],
    rfl, by simp⟩

end MorningBriefRefreshBrief
