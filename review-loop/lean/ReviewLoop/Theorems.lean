import Contract.ReviewLoop

/-! The guarantees the /review-loop contract makes, each stated and proved here against
    `Contract.ReviewLoop`, which extract.sh generates from the SKILL.md Lean block. None of them
    claims that the loop as a whole terminates. -/

namespace ReviewLoop

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptySession : Nonempty (type_of% @Session) := ⟨Unit⟩
instance instNonemptyInForce : Nonempty (type_of% @inForce) := ⟨fun _ => none⟩
instance instNonemptyRefuted : Nonempty (type_of% @Refuted) := ⟨fun _ _ => False⟩
instance instNonemptyProvenance : Nonempty (type_of% @provenance) := ⟨fun _ _ => .introduced⟩
instance instNonemptySettledDisp : Nonempty (type_of% @settled) := ⟨fun _ _ => none⟩
instance instNonemptyClassOf : Nonempty (type_of% @classOf) := ⟨fun _ _ => .mechanical⟩
instance instNonemptyLicensed : Nonempty (type_of% @Licensed) := ⟨fun _ _ => False⟩
instance instNonemptyAllDispositioned : Nonempty (type_of% @AllDispositioned) := ⟨fun _ => False⟩
instance instNonemptyRecurrencePending : Nonempty (type_of% @RecurrencePending) := ⟨fun _ => False⟩
instance instNonemptyEditedSinceReview : Nonempty (type_of% @EditedSinceReview) := ⟨fun _ => False⟩
instance instNonemptyGoalRead : Nonempty (type_of% @GoalRead) := ⟨fun _ => False⟩
instance instNonemptyNoSettledRepair : Nonempty (type_of% @NoSettledRepair) := ⟨fun _ => False⟩
instance instNonemptyAllHandled : Nonempty (type_of% @AllHandled) := ⟨fun _ => False⟩
instance instNonemptyLatest : Nonempty (type_of% @latest) := ⟨fun _ => none⟩
instance instNonemptyHead : Nonempty (type_of% @head) := ⟨fun _ => ""⟩
instance instNonemptyFull : Nonempty (type_of% @Full) := ⟨fun _ _ _ => False⟩
instance instNonemptyNoNew : Nonempty (type_of% @NoNew) := ⟨fun _ _ _ => False⟩
instance instNonemptyHeld : Nonempty (type_of% @Held) := ⟨fun _ _ _ => False⟩
instance instNonemptyChallenge : Nonempty (type_of% @challenge) := ⟨fun _ => false⟩
instance instNonemptyAPass : Nonempty (type_of% @aPass) := ⟨fun _ => ⟨0, 0, false, false⟩⟩

/-- An A round that keeps the loop in Phase A strictly lowers the frozen set's outstanding count
    and leaves some outstanding. A run of A rounds is bounded by twice the frozen set only where
    each round's `before` is the previous A round's `after`, as `APass` defines it. -/
theorem A_shrinks {p : APass} (h : nextPhase .a p = .a) : p.after < p.before ∧ 0 < p.after := by
  unfold nextPhase at h
  by_cases h1 : (p.recurred || p.otherJudgment) = true
  · simp [h1] at h
  · by_cases h2 : p.after = 0
    · simp [h1, h2] at h
    · by_cases h3 : p.after < p.before
      · exact ⟨h3, Nat.pos_of_ne_zero h2⟩
      · simp [h1, h2, h3] at h

/-- Once a round is a B round, the next round is a B round too, a repair included. -/
theorem one_way_handoff {s : Session} {r : Round} (hl : latest s = some r) (hb : r.phase = .b) :
    upcoming s = .b := by
  unfold upcoming
  rw [hl]
  cases hi : inForce s with
  | none => rfl
  | some d => simp [hb, nextPhase]

/-- With an invariant in dispute or a consequential risk to challenge before the first edit, the
    first round is a B round. -/
theorem direct_B_entry {s : Session} {d : Sources} (hi : inForce s = some d)
    (hl : latest s = none) (hc : challenge s = true) : upcoming s = .b := by
  simp [upcoming, hi, hl, hc, startPhase]

/-- With two or more sources in force, no qualifying exit is read from an A round. -/
theorem no_qualifying_exit_in_A {s : Session} {d : Sources} {r : Round}
    (hi : inForce s = some d) (hd : d.dual = true) (hl : latest s = some r)
    (ha : r.phase = .a) : ¬ Converged s ∧ ¬ Settled s := by
  have hnb : ¬ LatestB s := by simp [LatestB, hl, ha]
  constructor
  · intro h
    simp only [Converged, hi] at h
    obtain ⟨-, -, hR, -⟩ := h
    unfold Reviewed at hR
    exact hnb (hR.1 hd)
  · intro h
    simp only [Settled, hi] at h
    obtain ⟨-, -, hR⟩ := h
    unfold Reviewed at hR
    exact hnb (hR.1 hd)

/-- With two or more sources in force, a qualifying exit rests on a B round that is the latest
    round, on the artifact standing now with no edit since, with a full usable return from every
    source in force in that same round. -/
theorem exit_requires_fresh_dual_B {s : Session} {d : Sources} (hi : inForce s = some d)
    (hd : d.dual = true) (h : Converged s ∨ Settled s) :
    ∃ r, latest s = some r ∧ r.phase = .b ∧ r.artifact = head s ∧ ¬ EditedSinceReview s ∧
      ∀ x ∈ d.toList, x ∈ r.returned ∧ Full s r x := by
  have key : Ended s ∧ Reviewed s d := by
    rcases h with h | h
    · simp only [Converged, hi] at h
      exact ⟨h.1, h.2.2.1⟩
    · simp only [Settled, hi] at h
      exact ⟨h.1, h.2.2⟩
  obtain ⟨hE, hR⟩ := key
  unfold Ended at hE
  unfold Reviewed at hR
  obtain ⟨hB, hall⟩ := hR
  have hlb := hB hd
  cases hl : latest s with
  | none => simp [LatestB, hl] at hlb
  | some r =>
    have hfirst := hall d.first (by simp [Sources.toList])
    simp only [FullyReviewed, hl] at hfirst
    refine ⟨r, rfl, ?_, hfirst.1, hE.2.1, ?_⟩
    · simpa [LatestB, hl] using hlb
    · intro x hx
      have hx' := hall x hx
      simp only [FullyReviewed, hl] at hx'
      exact hx'.2

/-- The split consult runs only in a B round: an A round schedules one source, so no two distinct
    scheduled sources can split. -/
theorem split_consult_only_in_B {s : Session} {r : Round} (h : SplitConsult s r) :
    r.phase = .b := by
  cases hp : r.phase with
  | b => rfl
  | a =>
    obtain ⟨-, x, hx, y, hy, hne, -⟩ := h
    simp only [Round.scheduled, hp, schedule, List.mem_filter] at hx hy
    have hxc : x = claude := by simpa using hx.2
    have hyc : y = claude := by simpa using hy.2
    exact absurd (hxc.trans hyc.symm) hne

end ReviewLoop
