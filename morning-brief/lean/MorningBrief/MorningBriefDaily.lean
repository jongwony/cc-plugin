import SkillContract.MorningBriefDaily

/-! The guarantees the morning-brief `daily` contract makes, each stated and proved here against
    `SkillContract.MorningBriefDaily`, which extract.sh generates from the SKILL.md Lean block. -/

namespace MorningBriefDaily

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptyContext : Nonempty (type_of% @Context) := ⟨Unit⟩
instance instNonemptyDayKind : Nonempty (type_of% @dayKind) := ⟨fun _ => .working⟩
instance instNonemptyPreviousInUse : Nonempty (type_of% @previousInUse) := ⟨fun _ => false⟩

/-- A firing starts no brief on a day that is not a working day: it only renews the task. -/
theorem fire_off_day {c : Context} (o : Observed) (h : isWorking (dayKind c) = false) :
    fire c o = [.renew taskPrompt] := by
  simp [fire, h]

/-- A firing starts no second brief once today's brief is saved: it only renews the task. -/
theorem fire_after_saved (c : Context) {o : Observed} (h : o.briefSaved = true) :
    fire c o = [.renew taskPrompt] := by
  simp [fire, h]

/-- Every brief Stint a firing spawns comes with its one-shot deadline. -/
theorem fire_spawn_has_deadline {c : Context} {o : Observed} (h : Act.spawn ∈ fire c o) :
    Act.scheduleDeadline deadlinePrompt ∈ fire c o := by
  unfold fire at *
  split at h <;> simp_all [startBrief]

/-- Settling never spawns a brief Stint a third time: once one was respawned today, a failed
    brief is reported and nothing is spawned. -/
theorem settle_no_third_spawn {o : Observed} (h : o.respawned = true) :
    Act.spawn ∉ settle o := by
  unfold settle
  split <;> simp_all

end MorningBriefDaily
