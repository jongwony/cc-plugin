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
instance instNonemptyFit : Nonempty (type_of% @fit) := ⟨fun _ => .notRun⟩
instance instNonemptyWritten : Nonempty (type_of% @written) := ⟨fun _ => []⟩
instance instNonemptyChainKey : Nonempty (type_of% @chainKey) := ⟨fun _ _ => none⟩
instance instNonemptyInBatch : Nonempty (type_of% @InBatch) := ⟨fun _ _ => False⟩
instance instNonemptyBlocksMerge : Nonempty (type_of% @BlocksMerge) := ⟨fun _ _ => False⟩
instance instNonemptyUserHeld : Nonempty (type_of% @UserHeld) := ⟨fun _ _ => False⟩
instance instNonemptyRiskOpen : Nonempty (type_of% @RiskOpen) := ⟨fun _ _ => False⟩
instance instNonemptyBeyondAsk : Nonempty (type_of% @BeyondAsk) := ⟨fun _ _ => False⟩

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

/-- The exit reads the fit pass only through `Fit.clean`: it is `converged` exactly where the pass
    ran clean and the rounds read `Converged`, and `settled` exactly where the pass ran clean and the
    rounds read `Settled` but not `Converged`. That the pass lies outside the round's findings —
    `Converged` and `Settled` read no judgment of it — is the build-time check at the end of this
    module. -/
theorem fit_outside_round_findings {s : Session} :
    (exitAs s = .converged ↔ (fit s).clean = true ∧ Converged s) ∧
    (exitAs s = .settled ↔ (fit s).clean = true ∧ ¬ Converged s ∧ Settled s) := by
  unfold exitAs
  by_cases hc : (fit s).clean = true
  · by_cases hC : Converged s
    · simp [hc, hC]
    · by_cases hS : Settled s
      · simp [hc, hC, hS]
      · simp [hc, hC, hS]
  · simp [hc]

/-- An exit decision the fit pass returned, one that blocks the merge included, leaves a `Converged`
    exit `Converged`. -/
theorem fit_decisions_keep_converged {s : Session} {b : Snapshot} {items : List FitItem}
    (hc : Converged s) (hf : fit s = .ran b b items) (hd : ∀ i ∈ items, ∃ m, i = .decision m) :
    exitAs s = .converged := by
  have hclean : (fit s).clean = true := by
    simp only [hf, Fit.clean, beq_self_eq_true, Bool.true_and, Bool.not_eq_eq_eq_not,
      Bool.not_true, List.any_eq_false]
    intro i hi
    obtain ⟨m, rfl⟩ := hd i hi
    simp [FitItem.withholds]
  exact (fit_outside_round_findings.1).2 ⟨hclean, hc⟩

/-- The fit pass never raises an exit: a qualifying exit rests on a fit pass that ran clean and on
    `Converged` or `Settled` as the rounds read it. -/
theorem qualifying_exit_rests_on_fit {s : Session} (h : exitAs s ≠ .notConverged) :
    (fit s).clean = true ∧ (Converged s ∨ Settled s) := by
  unfold exitAs at h
  by_cases hc : (fit s).clean = true
  · refine ⟨hc, ?_⟩
    simp only [hc, ite_true] at h
    by_cases hC : Converged s
    · exact Or.inl hC
    · by_cases hS : Settled s
      · exact Or.inr hS
      · simp [hC, hS] at h
  · simp [hc] at h

/-- The withheld exit: where the fit pass did not run, ran only to report at a stop, was
    interrupted before it returned, saw the snapshot change under it, showed an exit premise false,
    or discarded a result the exit rested on, the exit is `notConverged`. -/
theorem withheld_exit {s : Session}
    (h : fit s = .notRun ∨ (∃ b a items, fit s = .atStop b a items) ∨
      (∃ b a, fit s = .interrupted b a) ∨
      ∃ b a items, fit s = .ran b a items ∧
        (b ≠ a ∨ .premiseFalse ∈ items ∨ .discarded true ∈ items)) :
    exitAs s = .notConverged := by
  have hc : (fit s).clean = false := by
    rcases h with h | ⟨b, a, items, h⟩ | ⟨b, a, h⟩ | ⟨b, a, items, hf, hx⟩
    · simp [h, Fit.clean]
    · simp [h, Fit.clean]
    · simp [h, Fit.clean]
    · rw [hf]
      rcases hx with hne | hp | hw
      · simp [Fit.clean, hne]
      · have : items.any FitItem.withholds = true :=
          List.any_eq_true.mpr ⟨_, hp, rfl⟩
        simp [Fit.clean, this]
      · have : items.any FitItem.withholds = true :=
          List.any_eq_true.mpr ⟨_, hw, rfl⟩
        simp [Fit.clean, this]
  simp [exitAs, hc]

/-- A snapshot change under any pass that began — at the loop's own end, at a stop, or interrupted —
    yields an exit decision that blocks the merge. -/
theorem changed_blocks_merge {f : Fit} (h : f.changed = true) : true ∈ f.exitDecisions := by
  simp [Fit.exitDecisions, h]

/-! ── Chains, the beyond-the-ask list, delegated answers, and the state file ── -/

/-- The closed-list carry: once the list is closed, beyond-the-ask work outside its batch that does
    not block the merge. -/
def ClosedCarry (s : Session) (f : Finding) : Prop :=
  (store s).closed = true ∧ BeyondAsk s f ∧ ¬ InBatch s f ∧ ¬ BlocksMerge s f

/-- A chain's second link, its delegated answer unused, is a decision whatever ground would settle
    its repair, unless the closed list carries it. -/
theorem second_link_decides {s : Session} {f : Finding} (hl : SecondLink s f)
    (hd : settled s f ≠ some .dropped) (hc : settled s f ≠ some .carried)
    (hcc : ¬ ClosedCarry s f) : handling s f = .decide := by
  have hs : ¬ Spent s f := by
    rintro ⟨c, hc1, hc2⟩
    obtain ⟨c', hc1', hc2', -⟩ := hl
    rw [hc1] at hc1'
    cases hc1'
    rw [hc2] at hc2'
    cases hc2'
  unfold ClosedCarry at hcc
  unfold handling
  simp only [hs, ↓reduceIte]
  cases h : settled s f with
  | none => simp [hcc, hl]
  | some d => cases d <;> simp_all

/-- A finding on a spent chain is a decision whatever ground would drop or carry it, and only the
    user's own answer settles it: the loop writes no more repairs of that chain's invariant. -/
theorem spent_chain_writes_no_more {s : Session} {f : Finding} (hs : Spent s f) :
    handling s f = .decide ∧ answerer s f = .user := by
  refine ⟨?_, by simp [answerer, hs]⟩
  unfold handling
  simp only [hs, ↓reduceIte]

/-- Decision 10's reach: a repair resting on a value only the user holds, and an open Phase 4
    step 2 risk, take the user's own answer. -/
theorem user_answers_reach {s : Session} {f : Finding} (h : UserHeld s f ∨ RiskOpen s f) :
    answerer s f = .user := by
  rcases h with h | h <;> simp [answerer, h]

/-- A repair with an open risk is not written. -/
theorem open_risk_waits {s : Session} {f : Finding} (hr : RiskOpen s f) :
    handling s f ≠ .apply := by
  unfold handling
  by_cases hs : Spent s f
  · simp [hs]
  · simp only [hs, ↓reduceIte]
    split
    · simp
    · simp
    · by_cases hcc : (store s).closed = true ∧ BeyondAsk s f ∧ ¬ InBatch s f ∧ ¬ BlocksMerge s f
      · simp [hcc]
      · simp [hcc, hr]

/-- A repair resting on a value only the user holds is not written without the user's answer. -/
theorem user_held_waits {s : Session} {f : Finding} (hu : UserHeld s f) :
    handling s f ≠ .apply := by
  unfold handling
  by_cases hs : Spent s f
  · simp [hs]
  · simp only [hs, ↓reduceIte]
    split
    · simp
    · simp
    · by_cases hcc : (store s).closed = true ∧ BeyondAsk s f ∧ ¬ InBatch s f ∧ ¬ BlocksMerge s f
      · simp [hcc]
      · simp [hcc, hu]

/-- A link on an answered chain is not written on its own: unless the answer's direction settles
    it as repaired, it is not applied, and any decision on it takes the user's own answer. -/
theorem answered_link_not_applied_alone {s : Session} {f : Finding} (ha : Answered s f)
    (hn : settled s f ≠ some .applied) :
    handling s f ≠ .apply ∧ answerer s f = .user := by
  refine ⟨?_, by simp [answerer, ha]⟩
  unfold handling
  by_cases hs : Spent s f
  · simp [hs]
  · simp only [hs, ↓reduceIte]
    split
    · simp
    · simp
    · by_cases hcc : (store s).closed = true ∧ BeyondAsk s f ∧ ¬ InBatch s f ∧ ¬ BlocksMerge s f
      · simp [hcc]
      · by_cases hr : RiskOpen s f ∨ UserHeld s f ∨ SecondLink s f
        · simp [hcc, hr]
        · simp [hcc, hr, ha, hn]

/-- Once the beyond-the-ask list is closed, beyond-the-ask work outside the batch that does not
    block the merge is not written, and no decision on it is answered under delegation. -/
theorem closed_list_writes_nothing_beyond {s : Session} {f : Finding} (h : ClosedCarry s f) :
    handling s f ≠ .apply ∧ (handling s f = .decide → answerer s f = .user) := by
  unfold ClosedCarry at h
  by_cases hs : Spent s f
  · refine ⟨?_, fun _ => by simp [answerer, hs]⟩
    unfold handling
    simp [hs]
  · unfold handling
    simp only [hs, ↓reduceIte]
    split
    · simp
    · simp
    · simp [h]

/-- An open decision holds only the sites that depend on it: a site depending on no open decision
    is written in the same pass. -/
theorem independent_site_written (ds : List String) {x : Site}
    (h : ∀ d ∈ x.dependsOn, d ∉ ds) : x.writable ds = true := by
  simp only [Site.writable, List.all_eq_true]
  intro d hd
  simpa using h d hd

/-- A site depending on an open decision waits. -/
theorem dependent_site_waits {ds : List String} {x : Site} {d : String}
    (hx : d ∈ x.dependsOn) (hd : d ∈ ds) : x.writable ds = false := by
  simp only [Site.writable, List.all_eq_false]
  exact ⟨d, hx, by simpa using hd⟩

/-- How far a delegated answer has gone. -/
def ChainAnswer.rank : ChainAnswer → Nat
  | .unused => 0
  | .used   => 1
  | .spent  => 2

/-- `st'` keeps everything `st` holds: the list stays closed, and each chain has no fewer links and
    an answer no less far gone. -/
def Store.Keeps (st st' : Store) : Prop :=
  (st.closed = true → st'.closed = true) ∧
  ∀ k c, st.chains k = some c → ∃ c', st'.chains k = some c' ∧
    c.links ≤ c'.links ∧ c.answer.rank ≤ c'.answer.rank

theorem Store.Keeps.refl (st : Store) : st.Keeps st :=
  ⟨id, fun _ c h => ⟨c, h, Nat.le_refl _, Nat.le_refl _⟩⟩

theorem Store.Keeps.trans {a b c : Store} (h₁ : a.Keeps b) (h₂ : b.Keeps c) : a.Keeps c := by
  refine ⟨fun h => h₂.1 (h₁.1 h), fun k x hx => ?_⟩
  obtain ⟨y, hy, l₁, r₁⟩ := h₁.2 k x hx
  obtain ⟨z, hz, l₂, r₂⟩ := h₂.2 k y hy
  exact ⟨z, hz, Nat.le_trans l₁ l₂, Nat.le_trans r₁ r₂⟩

/-- Writing a chain no less far along than the one it replaces keeps the store. -/
private theorem keeps_set {st : Store} {k : String} {c c' : Chain} (hk : st.chains k = some c)
    (hl : c.links ≤ c'.links) (hr : c.answer.rank ≤ c'.answer.rank) :
    st.Keeps (st.set k c') := by
  refine ⟨fun h => h, fun k' x hx => ?_⟩
  by_cases e : k' = k
  · subst e
    rw [hk] at hx
    cases hx
    exact ⟨c', by simp [Store.set], hl, hr⟩
  · exact ⟨x, by simp [Store.set, e, hx], Nat.le_refl _, Nat.le_refl _⟩

/-- Every write `Store.step` names keeps what the store held. -/
theorem Store.keeps_step (st : Store) (e : Event) : st.Keeps (st.step e) := by
  cases e with
  | link k =>
    simp only [Store.step]
    split
    · next c hk => exact keeps_set hk (Nat.le_succ _) (Nat.le_refl _)
    · next hk =>
      refine ⟨fun h => h, fun k' x hx => ?_⟩
      by_cases e : k' = k
      · subst e; rw [hk] at hx; cases hx
      · exact ⟨x, by simp [Store.set, e, hx], Nat.le_refl _, Nat.le_refl _⟩
  | answer k =>
    simp only [Store.step]
    split
    · next c hk =>
      split
      · next h => exact keeps_set hk (Nat.le_refl _) (by simp [h.1, ChainAnswer.rank])
      · exact Store.Keeps.refl _
    · exact Store.Keeps.refl _
  | violate k =>
    simp only [Store.step]
    split
    · next c hk =>
      split
      · next h => exact keeps_set hk (Nat.le_refl _) (by simp [h, ChainAnswer.rank])
      · exact Store.Keeps.refl _
    · exact Store.Keeps.refl _
  | close =>
    simp only [Store.step]
    split
    · exact Store.Keeps.refl _
    · exact ⟨fun _ => rfl, fun _ c h => ⟨c, h, Nat.le_refl _, Nat.le_refl _⟩⟩
  | restore => exact Store.Keeps.refl _

/-- Across any sequence of the writes `Store.step` names, `restore` among them, a closed list stays
    closed, and no chain loses a link or takes back its answer. -/
theorem Store.keeps_run (st : Store) (es : List Event) : st.Keeps (es.foldl Store.step st) := by
  induction es generalizing st with
  | nil => exact Store.Keeps.refl _
  | cons e es ih => exact (Store.keeps_step st e).trans (ih (st.step e))

/-- A chain whose delegated answer is taken stays used or spent through any later sequence of the
    writes `Store.step` names, `restore` among them. -/
theorem delegated_answer_stays_consumed {st : Store} {k : String} {c : Chain}
    (hk : st.chains k = some c) (hc : c.answer ≠ .unused) (es : List Event) :
    ∃ c', (es.foldl Store.step st).chains k = some c' ∧ c'.answer ≠ .unused := by
  obtain ⟨c', hc', -, hr⟩ := (Store.keeps_run st es).2 k c hk
  refine ⟨c', hc', fun h => ?_⟩
  cases ha : c.answer <;> simp_all [ChainAnswer.rank]

/-- A chain's first link starts it with one link and its answer unused. -/
theorem first_link_starts_chain {st : Store} {k : String} (hk : st.chains k = none) :
    (st.step (.link k)).chains k = some ⟨1, .unused⟩ := by
  simp [Store.step, hk, Store.set]

/-- A finding on a chain with one link and its answer unused is neither a second link nor spent,
    so `handling` reads it as it reads any other finding. -/
theorem first_link_not_chain_decided {s : Session} {f : Finding}
    (h : chainOf s f = some ⟨1, .unused⟩) : ¬ SecondLink s f ∧ ¬ Spent s f := by
  constructor
  · rintro ⟨c, hc, -, hl⟩
    rw [h] at hc
    cases hc
    simp at hl
  · rintro ⟨c, hc, ha⟩
    rw [h] at hc
    cases hc
    cases ha

/-- A chain whose delegated answer is taken does not take a second one. -/
theorem delegated_answer_once {st : Store} {k : String} {c : Chain}
    (hk : st.chains k = some c) (hc : c.answer ≠ .unused) : st.step (.answer k) = st := by
  simp [Store.step, hk, hc]

/-- The beyond-the-ask list closes once: closing a closed list writes nothing. -/
theorem close_once {st : Store} (h : st.closed = true) : st.step .close = st := by
  simp [Store.step, h]

/-- The store `handling` reads keeps what any prefix of its writes left: whatever was written
    first, the writes after it take nothing back. -/
theorem store_keeps_prefix {s : Session} {pre es : List Event} (hw : written s = pre ++ es) :
    (pre.foldl Store.step Store.empty).Keeps (store s) := by
  unfold store
  rw [hw, List.foldl_append]
  exact Store.keeps_run _ es

/-- A delegated answer written to the store stays consumed in the store `handling` reads, through
    every later write, a restore among them. -/
theorem written_answer_stays_consumed {s : Session} {pre es : List Event} {k : String} {c : Chain}
    (hw : written s = pre ++ es) (hk : (pre.foldl Store.step Store.empty).chains k = some c)
    (hc : c.answer ≠ .unused) :
    ∃ c', (store s).chains k = some c' ∧ c'.answer ≠ .unused := by
  obtain ⟨c', hc', -, hr⟩ := (store_keeps_prefix hw).2 k c hk
  refine ⟨c', hc', fun h => ?_⟩
  cases ha : c.answer <;> simp_all [ChainAnswer.rank]

/-- A chain spent by any prefix of the writes stays spent in the store `handling` reads: every
    finding keyed to it is a decision, and only the user's own answer settles it. -/
theorem written_spent_writes_no_more {s : Session} {f : Finding} {pre es : List Event} {k : String}
    {c : Chain} (hw : written s = pre ++ es) (hk : (pre.foldl Store.step Store.empty).chains k = some c)
    (hc : c.answer = .spent) (hf : chainKey s f = some k) :
    handling s f = .decide ∧ answerer s f = .user := by
  obtain ⟨c', hc', -, hr⟩ := (store_keeps_prefix hw).2 k c hk
  have hsp : c'.answer = .spent := by
    rw [hc] at hr
    cases ha : c'.answer <;> simp_all [ChainAnswer.rank]
  exact spent_chain_writes_no_more ⟨c', by simp [chainOf, hf, hc'], hsp⟩

/-! `Converged` and `Settled` read no judgment of the exit's fit pass. The build fails if either
    comes to depend on `fit`, or on any judgment not listed below. -/

/--
info: 'ReviewLoop.Converged' depends on axioms: [AllDispositioned,
 EditedSinceReview,
 Full,
 GoalRead,
 NoNew,
 NoSettledRepair,
 RecurrencePending,
 Session,
 head,
 inForce,
 trace]
-/
#guard_msgs in #print axioms Converged

/--
info: 'ReviewLoop.Settled' depends on axioms: [AllHandled,
 EditedSinceReview,
 Full,
 GoalRead,
 NoSettledRepair,
 RecurrencePending,
 Session,
 head,
 inForce,
 trace]
-/
#guard_msgs in #print axioms Settled

end ReviewLoop
