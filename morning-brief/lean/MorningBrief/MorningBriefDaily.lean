import SkillContract.MorningBriefDaily

/-! The guarantees the morning-brief `daily` contract makes, each stated and proved here against
    `SkillContract.MorningBriefDaily`, which extract.sh generates from the SKILL.md Lean block. -/

namespace MorningBriefDaily

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptyContext : Nonempty (type_of% @Context) := ⟨Unit⟩
instance instNonemptyDayKind : Nonempty (type_of% @dayKind) := ⟨fun _ => .working⟩
instance instNonemptyPreviousInUse : Nonempty (type_of% @previousInUse) := ⟨fun _ => false⟩

/-- On a rest day with no brief session and no saved brief, a firing spawns a rest session with
    its check. -/
theorem fire_rest_day {c : Context} {o : Observed} (hr : modeOf (dayKind c) = .rest)
    (ht : o.today = .none) (hs : o.briefSaved = false) :
    Act.spawn .rest ∈ fire c o ∧ Act.scheduleCheck checkPrompt ∈ fire c o := by
  simp [fire, carry, startBrief, ht, hs, hr]

/-- At every moment, a brief session is spawned only where today has none and no brief is saved:
    a session that stopped is never replaced by another. -/
theorem spawn_only_where_none {c : Context} {o : Observed} {m : Mode}
    (h : Act.spawn m ∈ fire c o ∨ Act.spawn m ∈ check c o ∨ Act.spawn m ∈ hostStart c o) :
    o.today = .none ∧ o.briefSaved = false := by
  rcases o with ⟨saved, today, cutoff, daily, weekday⟩
  cases saved <;> cases today <;> cases cutoff <;> cases daily <;> cases weekday <;>
    simp_all [fire, check, hostStart, carry, taskActs]

/-- A stopped brief session is reported and woken, with the next check scheduled: by the
    recurring task at any time, by the check and the host's start before the cutoff. -/
theorem stopped_is_woken (c : Context) {o : Observed} (h : o.today = .stopped) :
    (Act.reportFailure ∈ fire c o ∧ Act.wake ∈ fire c o ∧
        Act.scheduleCheck checkPrompt ∈ fire c o) ∧
      (o.beforeCutoff = true →
        (Act.reportFailure ∈ check c o ∧ Act.wake ∈ check c o ∧
            Act.scheduleCheck checkPrompt ∈ check c o) ∧
          (Act.reportFailure ∈ hostStart c o ∧ Act.wake ∈ hostStart c o ∧
            Act.scheduleCheck checkPrompt ∈ hostStart c o)) := by
  refine ⟨by simp [fire, carry, h], fun hb => ?_⟩
  simp [check, hostStart, carry, h, hb]

/-- Before the cutoff, no moment leaves an unfinished brief without a check to come. -/
theorem unfinished_keeps_check (c : Context) {o : Observed} (hb : o.beforeCutoff = true)
    (hu : (o.today = .none ∧ o.briefSaved = false) ∨ o.today = .working ∨ o.today = .stopped) :
    Act.scheduleCheck checkPrompt ∈ fire c o ∧ Act.scheduleCheck checkPrompt ∈ check c o ∧
      Act.scheduleCheck checkPrompt ∈ hostStart c o := by
  rcases hu with ⟨ht, hs⟩ | ht | ht <;> simp_all [fire, check, hostStart, carry, startBrief]

/-- Once today's brief session has finished, a firing only renews the task, a check does nothing,
    and the host's start only tends the task. -/
theorem finished_is_left (c : Context) {o : Observed} (h : o.today = .finished) :
    fire c o = [.renew taskPrompt] ∧ check c o = [] ∧ hostStart c o = taskActs o := by
  simp [fire, check, hostStart, carry, h]

/-- From the cutoff on, a check reports a brief still unfinished and does nothing else, so the
    day's checks end. -/
theorem check_ends_at_cutoff (c : Context) {o : Observed} (h : o.beforeCutoff = false) :
    ((o.today = .none ∧ o.briefSaved = false) ∨ o.today = .working ∨ o.today = .stopped →
        check c o = [.reportFailure]) ∧
      ((o.today = .none ∧ o.briefSaved = true) ∨ o.today = .finished → check c o = []) := by
  rcases o with ⟨saved, today, cutoff, daily, weekday⟩
  cases saved <;> cases today <;> simp_all [check]

/-- Where an interrupted move left both tasks, the host drops the weekday task and creates no
    task. -/
theorem drop_obsolete_creates_none (c : Context) {o : Observed} (hd : o.dailyTask = true)
    (hw : o.weekdayTask = true) (p : String) :
    Act.renew p ∉ hostStart c o ∧ Act.recreate p ∉ hostStart c o ∧
      Act.dropObsolete ∈ hostStart c o := by
  rcases o with ⟨saved, today, cutoff, daily, weekday⟩
  cases saved <;> cases today <;> cases cutoff <;>
    simp_all [hostStart, check, taskActs, carry, startBrief] <;> split <;> simp

end MorningBriefDaily
