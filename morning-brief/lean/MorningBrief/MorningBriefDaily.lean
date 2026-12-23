import SkillContract.MorningBriefDaily

/-! The guarantees the morning-brief `daily` contract makes, each stated and proved here against
    `SkillContract.MorningBriefDaily`, which extract.sh generates from the SKILL.md Lean block. -/

namespace MorningBriefDaily

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptyContext : Nonempty (type_of% @Context) := ⟨Unit⟩
instance instNonemptyDayKind : Nonempty (type_of% @dayKind) := ⟨fun _ => .working⟩
instance instNonemptyPreviousInUse : Nonempty (type_of% @previousInUse) := ⟨fun _ => false⟩

/-- On a rest day with no saved brief, no live brief session and fewer than two spawned today, a
    firing spawns a rest session with its deadline. -/
theorem fire_rest_day {c : Context} {o : Observed} (hr : modeOf (dayKind c) = .rest)
    (hs : o.briefSaved = false) (ha : o.sessionAlive = false) (hn : o.respawned = false) :
    Act.spawn .rest ∈ fire c o ∧ Act.scheduleDeadline deadlinePrompt ∈ fire c o := by
  simp [fire, startBrief, hs, ha, hn, hr]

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

/-- A host that starts before the cutoff, with no saved brief, no live brief session and fewer than
    two spawned today, spawns the day's brief session with its deadline. -/
theorem host_start_spawns {c : Context} {o : Observed} (hb : o.beforeCutoff = true)
    (hs : o.briefSaved = false) (ha : o.sessionAlive = false) (hn : o.respawned = false) :
    Act.spawn (modeOf (dayKind c)) ∈ hostStart c o ∧
      Act.scheduleDeadline deadlinePrompt ∈ hostStart c o := by
  simp [hostStart, startBrief, hb, hs, ha, hn]

/-- The moments that bring the host to this skill. -/
private inductive Moment
  | fire (c : Context)
  | settle
  | hostStart (c : Context)

/-- The acts a moment takes on what the host observes then. -/
private noncomputable def Moment.acts : Moment → Observed → List Act
  | .fire c, o      => MorningBriefDaily.fire c o
  | .settle, o      => MorningBriefDaily.settle o
  | .hostStart c, o => MorningBriefDaily.hostStart c o

private def Act.isSpawn : Act → Bool
  | .spawn _ => true
  | _        => false

/-- How many brief sessions these acts spawn. -/
private def spawns (as : List Act) : Nat := as.countP Act.isSpawn

/-- How many brief sessions a day's moments spawn, in all. -/
private noncomputable def daySpawns : List (Moment × Observed) → Nat
  | []             => 0
  | (m, o) :: rest => spawns (m.acts o) + daySpawns rest

/-- With `n` spawned before these moments, each observation has `respawned` true wherever two or
    more were spawned by then. Nothing else is assumed of what the host observes. -/
private def CountsSpawns : Nat → List (Moment × Observed) → Prop
  | _, []             => True
  | n, (m, o) :: rest => (2 ≤ n → o.respawned = true) ∧ CountsSpawns (n + spawns (m.acts o)) rest

private theorem spawns_startBrief (c : Context) : spawns (startBrief c) = 1 := by
  unfold startBrief
  split <;> split <;> simp [spawns, List.countP_cons, Act.isSpawn]

private theorem spawns_taskActs (o : Observed) : spawns (taskActs o) = 0 := by
  unfold taskActs
  split <;> simp [spawns, Act.isSpawn]

/-- Each moment spawns at most one brief session, and none once two were spawned today. -/
private theorem moment_spawns (m : Moment) (o : Observed) :
    spawns (m.acts o) ≤ if o.respawned then 0 else 1 := by
  cases m with
  | fire c =>
    have h := spawns_startBrief c
    simp only [spawns] at h
    simp only [Moment.acts, fire, spawns, List.countP_cons, Act.isSpawn]
    cases o.respawned <;> split <;> simp_all
  | settle =>
    simp only [Moment.acts, settle]
    cases o.respawned <;> split <;> split <;> simp [spawns, List.countP_cons, Act.isSpawn]
  | hostStart c =>
    have h := spawns_startBrief c
    have t := spawns_taskActs o
    simp only [spawns] at h t
    simp only [Moment.acts, hostStart, spawns, List.countP_append, t]
    cases o.respawned <;> split <;> simp_all

private theorem spawns_from {n : Nat} {day : List (Moment × Observed)} (hn : n ≤ 2)
    (h : CountsSpawns n day) : n + daySpawns day ≤ 2 := by
  induction day generalizing n with
  | nil => simpa [daySpawns] using hn
  | cons e rest ih =>
    obtain ⟨m, o⟩ := e
    obtain ⟨hr, hrest⟩ := h
    have hm := moment_spawns m o
    have hle : n + spawns (m.acts o) ≤ 2 := by
      by_cases h2 : 2 ≤ n
      · simp [hr h2] at hm
        omega
      · split at hm <;> omega
    have := ih hle hrest
    simp only [daySpawns]
    omega

/-- However a day's firings, settlements and host starts fall, it spawns at most two brief
    sessions, as long as each observation has `respawned` true once two were spawned. -/
theorem day_spawns_at_most_two {day : List (Moment × Observed)} (h : CountsSpawns 0 day) :
    daySpawns day ≤ 2 := by
  simpa using spawns_from (Nat.zero_le 2) h

/-- Where an interrupted move left both tasks, the host drops the weekday task and creates no
    task. -/
theorem drop_obsolete_creates_none (c : Context) {o : Observed} (hd : o.dailyTask = true)
    (hw : o.weekdayTask = true) (p : String) :
    Act.renew p ∉ hostStart c o ∧ Act.recreate p ∉ hostStart c o ∧
      Act.dropObsolete ∈ hostStart c o := by
  simp [hostStart, taskActs, hd, hw, startBrief]
  split <;> simp

end MorningBriefDaily
