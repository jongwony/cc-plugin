import Contract.Delphi

/-! The guarantees the /delphi contract makes, each stated and proved here against
    `Contract.Delphi`, which extract.sh generates from the SKILL.md Lean block. -/

namespace Delphi

/-! Every judgment the block declares has an inhabited type, so none assumes what nothing
    inhabits. Each witness names no judgment's value. -/
instance instNonemptySession : Nonempty (type_of% @Session) := ⟨Unit⟩
instance instNonemptyDispose : Nonempty (type_of% @dispose) := ⟨fun _ _ => .drop⟩
instance instNonemptyKeepsOpen : Nonempty (type_of% @keepsOpen) := ⟨fun _ _ => false⟩
instance instNonemptyRoundClear : Nonempty (type_of% @roundClear) := ⟨fun _ _ => false⟩

/-- An answer that counts is on its brief and carries a character other than ASCII whitespace
    (`Char.isWhitespace`: space, tab, carriage return, line feed). -/
theorem answered_nonempty {cur : Nat} {a : Answer} (h : answered cur (some a) = true) :
    a.brief = cur ∧ a.text.all Char.isWhitespace = false := by
  simp [answered] at h
  exact ⟨h.1, by simpa using h.2⟩

/-- A missing answer is not an answer. -/
theorem answered_none (cur : Nat) : answered cur none = false := rfl

/-- The consult stops only on a round on the current brief. -/
theorem stop_on_current {s : Session} {cur : Nat} {r : Round} (h : stop s cur r = true) :
    r.brief = cur := by
  simp [stop, Round.view] at h
  exact h.1.1.1.1.1

/-- The consult stops only on a round where both seats answered the current brief. -/
theorem stop_needs_both {s : Session} {cur : Nat} {r : Round} (h : stop s cur r = true) :
    answered cur (r.answers .first) = true ∧ answered cur (r.answers .second) = true := by
  have hd := stop_on_current h
  simp [stop, Round.view, Round.complete] at h
  subst hd
  exact h.1.1.1.1.2

/-- A round in which a seat has not answered its brief never stops the consult. -/
theorem unanswered_never_stops {s : Session} {cur : Nat} {r : Round} (h : r.complete = false) :
    stop s cur r = false := by
  simp [stop, Round.view, h]

/-- A round on an earlier brief never stops the consult. -/
theorem stale_never_stops {s : Session} {cur : Nat} {r : Round} (h : r.brief ≠ cur) :
    stop s cur r = false := by
  simp [stop, Round.view, h]

/-- The consult stops only on a round reviewed on its brief: a read or a waiver recorded on that
    brief, or `unavailable`. -/
theorem stop_needs_review {s : Session} {cur : Nat} {r : Round} (h : stop s cur r = true) :
    reviewed r.brief r.review = true := by
  simp [stop, Round.view] at h
  exact h.1.1.1.2

/-- A round not reviewed on its brief — no read, no waiver and no `unavailable`, or a read or a
    waiver on another brief — never stops the consult. -/
theorem unreviewed_never_stops {s : Session} {cur : Nat} {r : Round}
    (h : reviewed r.brief r.review = false) : stop s cur r = false := by
  simp [stop, Round.view, h]

/-- A reviewer's read on another brief does not clear this one. -/
theorem stale_review_never_stops {s : Session} {cur : Nat} {r : Round} {b : Nat}
    (hr : r.review = some (.read b)) (hb : b ≠ r.brief) : stop s cur r = false :=
  unreviewed_never_stops (by simp [reviewed, hr, hb])

/-- A waiver on another brief does not clear this one. -/
theorem stale_waiver_never_stops {s : Session} {cur : Nat} {r : Round} {b : Nat}
    (hr : r.review = some (.waived b)) (hb : b ≠ r.brief) : stop s cur r = false :=
  unreviewed_never_stops (by simp [reviewed, hr, hb])

/-- A round that is not `roundClear` — a pending choice that blocks closing, unfinished
    verification, an answer that does not evaluate the brief — never stops the consult, even with
    no objection. -/
theorem unclear_never_stops {s : Session} {cur : Nat} {r : Round}
    (h : roundClear s r.view = false) : stop s cur r = false := by
  simp only [stop, h, Bool.and_false, Bool.false_and]

/-- A round with a point whose disposition holds the brief open — an applied change, or a choice
    that blocks closing — never stops the consult. -/
theorem held_open_never_stops {s : Session} {cur : Nat} {r : Round} {p : Point}
    (hp : p ∈ r.view.points) (h : (dispose s p).holdsOpen = true) : stop s cur r = false := by
  have hne : (r.view.points.filter (fun p => (dispose s p).holdsOpen)) ≠ [] := by
    intro he
    have : p ∈ r.view.points.filter (fun p => (dispose s p).holdsOpen) := by
      simp [List.mem_filter, hp, h]
    rw [he] at this
    simp at this
  have hf : (r.view.points.filter (fun p => (dispose s p).holdsOpen)).isEmpty = false := by
    cases hl : r.view.points.filter (fun p => (dispose s p).holdsOpen) with
    | nil => exact absurd hl hne
    | cons _ _ => rfl
  simp only [stop]
  rw [hf]
  simp

/-- A stopping round raised nothing that keeps the consult open. -/
theorem stop_nothing_open {s : Session} {cur : Nat} {r : Round} (h : stop s cur r = true) :
    ∀ o ∈ r.objections, keepsOpen s o.point = false := by
  intro o ho
  simp [stop, Round.view] at h
  have := h.1.2 o ho
  simpa using this

/-- Whether a round stops depends only on its source-free view: two rounds with the same brief,
    the same completeness, the same review status and the same points stop alike, whichever
    sources raised the points. -/
theorem stop_depends_on_view (s : Session) (cur : Nat) {r₁ r₂ : Round}
    (h : r₁.view = r₂.view) : stop s cur r₁ = stop s cur r₂ := by
  simp only [stop, h]

/-- The disposition of an objection is independent of its `sources` field. It is not
    independence from the session, which the judgment also reads. -/
theorem dispose_ignores_sources (s : Session) {o₁ o₂ : Objection}
    (h : o₁.point = o₂.point) :
    dispose s o₁.point = dispose s o₂.point := by
  rw [h]

/-- Whether an objection keeps the consult open is independent of its `sources` field. -/
theorem keepsOpen_ignores_sources (s : Session) {o₁ o₂ : Objection}
    (h : o₁.point = o₂.point) : keepsOpen s o₁.point = keepsOpen s o₂.point := by
  rw [h]

/-- A host with no reviewer never blocks: a round recorded as `unavailable` stops exactly as the
    same round would with a reviewer that read its brief. -/
theorem unavailable_never_blocks (s : Session) (cur : Nat) (r : Round) :
    stop s cur { r with review := some .unavailable } =
      stop s cur { r with review := some (.read r.brief) } := by
  apply stop_depends_on_view
  simp [Round.view, Round.complete, reviewed]

/-- Where the consult stopped, the exit makes the panel's claim. -/
theorem exit_claim_stop {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} (h : stop s cur r = true)
    (hr : ∀ b, r.review ≠ some (.waived b)) :
    (exit s cur r items rawAt reviewerAt).claim =
      "this panel raised no new grounded objection to the current brief in this material" := by
  simp only [exit, h, ite_true]
  cases hrv : r.review with
  | none => rfl
  | some v =>
    cases v with
    | unavailable => rfl
    | read b => rfl
    | waived b => exact absurd hrv (hr b)

/-- Where the consult stopped on a round whose review was waived, the claim says so. -/
theorem exit_claim_waived {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} {b : Nat} (h : stop s cur r = true)
    (hr : r.review = some (.waived b)) :
    (exit s cur r items rawAt reviewerAt).claim =
      "this panel raised no new grounded objection to the current brief in this material; " ++
        "the outside review of this round was waived" := by
  simp [exit, h, hr, panelClaim]

/-- Where the consult did not stop, the exit says that it ended before a stopping round. -/
theorem exit_claim_early {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} (h : stop s cur r = false) :
    (exit s cur r items rawAt reviewerAt).claim =
      "the consult ended before a round on the current brief stopped it" := by
  simp [exit, h]

/-- A round that is not `roundClear` never issues the panel's claim. -/
theorem unclear_no_claim {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} (h : roundClear s r.view = false) :
    (exit s cur r items rawAt reviewerAt).claim =
      "the consult ended before a round on the current brief stopped it" :=
  exit_claim_early (unclear_never_stops h)

/-- The exit hands over exactly the open items it is given. -/
theorem exit_hands_over {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} :
    (exit s cur r items rawAt reviewerAt).toUser = items := rfl

/-- Where open items remain, the exit gives both seats' raw-answer pointers, then the reviewer's
    where any reviewer raw file was kept. -/
theorem exit_raw_when_open {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {reviewerAt : Option String} (h : items ≠ []) :
    (exit s cur r items rawAt reviewerAt).raw =
      [(.seat .first, rawAt .first), (.seat .second, rawAt .second)] ++
        (reviewerAt.map (Source.reviewer, ·)).toList := by
  simp [exit, h]

/-- Where open items remain and a reviewer raw file was kept, its pointer is in the exit. -/
theorem exit_raw_reviewer {s : Session} {cur : Nat} {r : Round}
    {items : List (Point × Reason × Bool)}
    {rawAt : Seat → String} {p : String} (h : items ≠ []) :
    (.reviewer, p) ∈ (exit s cur r items rawAt (some p)).raw := by
  simp [exit, h]

/-- Where no open item remains, the exit gives no raw-answer pointer. -/
theorem exit_no_raw_when_closed {s : Session} {cur : Nat} {r : Round}
    {rawAt : Seat → String} {reviewerAt : Option String} :
    (exit s cur r [] rawAt reviewerAt).raw = [] := by
  simp [exit]

end Delphi
