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

/-- A refresh publishes the page only where the page can take it, and every publication comes
    after the self-check has run on what goes out: wherever `.publish` stands in the refresh,
    `.selfCheck` stands before it. -/
theorem publish_after_self_check {o : Observed} {pre post : List Act}
    (h : refresh o = pre ++ .publish :: post) :
    o.pageable = true ∧ Act.selfCheck ∈ pre := by
  cases hb : o.briefSaved <;> cases hr : o.requested <;> cases hp : o.pageable <;>
    simp [refresh, hb, hr, hp] at h <;>
    rcases pre with _ | ⟨a1, _ | ⟨a2, _ | ⟨a3, _ | ⟨a4, _ | ⟨a5, _ | ⟨a6, _ | ⟨a7, _ | ⟨a8, pre⟩⟩⟩⟩⟩⟩⟩⟩ <;>
    simp_all

end MorningBriefRefreshBrief
