import SkillContract.MorningBriefDaily

/-! The guarantees the morning-brief `daily` contract makes, each stated and proved here against
    `SkillContract.MorningBriefDaily`, which extract.sh generates from the SKILL.md Lean block. -/

namespace MorningBriefDaily

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptyContext : Nonempty (type_of% @Context) := ⟨Unit⟩
instance instNonemptyDayKind : Nonempty (type_of% @dayKind) := ⟨fun _ => .working⟩
instance instNonemptyPreviousInUse : Nonempty (type_of% @previousInUse) := ⟨fun _ => false⟩

/-- On a rest day with no saved brief and no live brief session, a firing spawns a rest
    session with its deadline. -/
theorem fire_rest_day {c : Context} {o : Observed} (hr : modeOf (dayKind c) = .rest)
    (hs : o.briefSaved = false) (ha : o.sessionAlive = false) :
    Act.spawn .rest ∈ fire c o ∧ Act.scheduleDeadline deadlinePrompt ∈ fire c o := by
  simp [fire, startBrief, hs, ha, hr]

/-- A firing starts no second brief once today's brief is saved: it only renews the task. -/
theorem fire_after_saved (c : Context) {o : Observed} (h : o.briefSaved = true) :
    fire c o = [.renew taskPrompt] := by
  simp [fire, h]

/-- A firing starts no second brief while today's brief session is running: it only renews the
    task. -/
theorem fire_while_alive (c : Context) {o : Observed} (h : o.sessionAlive = true) :
    fire c o = [.renew taskPrompt] := by
  simp [fire, h]

/-- Every brief session a firing spawns, in either mode, comes with its one-shot deadline. -/
theorem fire_spawn_has_deadline {c : Context} {o : Observed} {m : Mode}
    (h : Act.spawn m ∈ fire c o) :
    Act.scheduleDeadline deadlinePrompt ∈ fire c o := by
  unfold fire at *
  split at h <;> simp_all [startBrief]

/-- A saved brief of either mode takes the ready push while none went out, and nothing once one
    did. -/
theorem settle_saved {o : Observed} (h : o.briefSaved = true) :
    settle o = if o.pushed then [] else [.pushReady] := by
  simp [settle, h]

/-- A failed first brief session whose mode can be read is respawned once, in that mode. -/
theorem settle_respawns_in_mode {o : Observed} {m : Mode} (hs : o.briefSaved = false)
    (hr : o.respawned = false) (hm : o.spawnedMode = some m) :
    Act.spawn m ∈ settle o ∧ Act.scheduleDeadline deadlinePrompt ∈ settle o := by
  simp [settle, hs, hr, hm]

/-- A failed brief session whose mode cannot be read is reported, and nothing is spawned. -/
theorem settle_unknown_mode {o : Observed} (hs : o.briefSaved = false)
    (hm : o.spawnedMode = none) :
    settle o = [.reportFailure] := by
  simp [settle, hs, hm]

/-- Settling never spawns a brief session a third time, in either mode: once one was respawned
    today, a failed brief is reported and nothing is spawned. -/
theorem settle_no_third_spawn {o : Observed} (h : o.respawned = true) (m : Mode) :
    Act.spawn m ∉ settle o := by
  unfold settle
  split
  · split <;> simp
  · split <;> simp_all

/-- Where an interrupted move left both tasks, the host drops the weekday task and creates no
    task. -/
theorem drop_obsolete_creates_none (c : Context) {o : Observed} (hd : o.dailyTask = true)
    (hw : o.weekdayTask = true) (p : String) :
    Act.renew p ∉ hostStart c o ∧ Act.recreate p ∉ hostStart c o ∧
      Act.dropObsolete ∈ hostStart c o := by
  simp [hostStart, taskActs, hd, hw, startBrief]
  split <;> simp

end MorningBriefDaily
