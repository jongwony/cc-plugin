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
instance instNonemptyTrace : Nonempty (type_of% @trace) := ⟨fun _ => []⟩
instance instNonemptyHead : Nonempty (type_of% @head) := ⟨fun _ => ""⟩
instance instNonemptyFull : Nonempty (type_of% @Full) := ⟨fun _ _ _ => False⟩
instance instNonemptyNoNew : Nonempty (type_of% @NoNew) := ⟨fun _ _ _ => False⟩
instance instNonemptyHeld : Nonempty (type_of% @Held) := ⟨fun _ _ _ => False⟩
instance instNonemptyChallenge : Nonempty (type_of% @challenge) := ⟨fun _ => false⟩

/-- A continued A round has strictly fewer outstanding frozen repairs than the A round before it.
    The frozen set is finite, so Phase A's progress is well-founded; nothing is claimed about the
    loop as a whole. -/
theorem A_shrinks {s : Session} {d : Sources} {r p : Round} {rest : List Round}
    (hi : inForce s = some d) (ht : trace s = r :: p :: rest) (hr : r.phase = .a)
    (hp : p.phase = .a) (hu : upcoming s = .a) : r.outstanding < p.outstanding := by
  simp [upcoming, hi, ht, prevA, hp, hr, nextPhase] at hu
  split at hu
  · split at hu
    · cases hu
    · split at hu
      · cases hu
      · split at hu
        · cases hu
        · split at hu
          · assumption
          · cases hu
  · cases hu

/-- Once a round is a B round, the next round is a B round too, a repair included. -/
theorem one_way_handoff {s : Session} {r : Round} {rest : List Round} (ht : trace s = r :: rest)
    (hb : r.phase = .b) : upcoming s = .b := by
  unfold upcoming
  rw [ht]
  cases hi : inForce s with
  | none => rfl
  | some d => simp [hb, nextPhase]

/-- With an invariant in dispute or a consequential risk to challenge before the first edit, the
    first round is a B round. -/
theorem direct_B_entry {s : Session} {d : Sources} (hi : inForce s = some d)
    (hl : latest s = none) (hc : challenge s = true) : upcoming s = .b := by
  have ht : trace s = [] := by simpa [latest] using hl
  simp [upcoming, hi, ht, hc, startPhase]

/-- Either qualifying exit carries `Ended` and the reviews `Reviewed` reads. -/
private theorem ended_reviewed {s : Session} {d : Sources} (hi : inForce s = some d)
    (h : Converged s ∨ Settled s) : Ended s ∧ Reviewed s d := by
  rcases h with h | h
  · simp only [Converged, hi] at h
    exact ⟨h.1, h.2.2.1⟩
  · simp only [Settled, hi] at h
    exact ⟨h.1, h.2.2⟩

/-- With two or more sources in force, no qualifying exit is read from an A round. -/
theorem no_qualifying_exit_in_A {s : Session} {d : Sources} {r : Round}
    (hi : inForce s = some d) (_hd : d.dual = true) (hl : latest s = some r)
    (ha : r.phase = .a) : ¬ Converged s ∧ ¬ Settled s := by
  have hnb : ¬ LatestB s := by simp [LatestB, hl, ha]
  exact ⟨fun h => hnb (ended_reviewed hi (Or.inl h)).2.1,
    fun h => hnb (ended_reviewed hi (Or.inr h)).2.1⟩

/-- With two or more sources in force, a qualifying exit rests on a B round that is the latest
    round, on the artifact standing now with no edit since, with a full usable return from every
    source in force in that same round. -/
theorem exit_requires_fresh_dual_B {s : Session} {d : Sources} (hi : inForce s = some d)
    (_hd : d.dual = true) (h : Converged s ∨ Settled s) :
    ∃ r, latest s = some r ∧ r.phase = .b ∧ r.artifact = head s ∧ ¬ EditedSinceReview s ∧
      ∀ x ∈ d.toList, x ∈ r.returned ∧ Full s r x := by
  obtain ⟨hE, hR⟩ := ended_reviewed hi h
  unfold Ended at hE
  unfold Reviewed at hR
  obtain ⟨hlb, hall⟩ := hR
  cases hl : latest s with
  | none => simp [LatestB, hl] at hlb
  | some r =>
    have hfirst := hall d.first (by simp [Sources.toList])
    simp only [FullyReviewed, AtLatest, hl, Round.full] at hfirst
    refine ⟨r, rfl, ?_, hfirst.1, hE.2.1, ?_⟩
    · simpa [LatestB, hl] using hlb
    · intro x hx
      have hx' := hall x hx
      simp only [FullyReviewed, AtLatest, hl, Round.full] at hx'
      exact hx'.2

/-- The split consult runs only in a B round: an A round schedules one source, so no two distinct
    scheduled sources can split. -/
theorem split_consult_only_in_B {s : Session} {r : Round} (h : SplitConsult s r) :
    r.phase = .b := by
  cases hp : r.phase with
  | b => rfl
  | a =>
    obtain ⟨-, x, hx, y, hy, hne, -⟩ := h
    simp only [Round.scheduled, hp, schedule] at hx hy
    split at hx <;> simp_all

end ReviewLoop
