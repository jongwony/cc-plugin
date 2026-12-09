import Audit.Check

/-! `gate`: the audit a cc-plugin Lean package runs after `lake build --wfail` (`gate.sh`).
    Each argument is one unit, its fields separated by `:`:

    - `contract:NS:CONTRACT:THEOREMS` — a SKILL.md block's contract and the module proving its
      guarantees, read by epistemic-protocols' `Audit.auditTarget` with no TOOL GROUNDING; every
      contract declaration, a judgment's type included, also rests only on
      `Audit.allowedAxioms` and the block's judgments.
    - `model:MODULE` — a model with no block: it declares no axiom, and every declaration rests
      only on `Audit.allowedAxioms`.

    In every unit a contract or model imports nothing beyond core Lean's prelude, and a
    Theorems module imports only its contract and that prelude. Each unit is audited in an
    environment importing only its own modules, so no other unit's declaration (a `Nonempty`
    witness among them) stands in for one this unit owes. Prints one `GATE` line per
    problem, or one `ok` line per clean unit; exits 1 when any unit has a problem. -/

open Lean Meta Audit

namespace Gate

inductive GateUnit
  | contract (ns contract theorems : Name)
  | model (module : Name)

def GateUnit.parse (s : String) : Except String GateUnit :=
  match s.splitOn ":" with
  | ["contract", ns, c, t] => .ok (.contract ns.toName c.toName t.toName)
  | ["model", m] => .ok (.model m.toName)
  | _ => .error s!"gate: unit `{s}` is not contract:NS:CONTRACT:THEOREMS or model:MODULE"

def GateUnit.modules : GateUnit → List Name
  | .contract _ c t => [c, t]
  | .model m => [m]

def GateUnit.label : GateUnit → String
  | .contract ns _ _ => ns.toString
  | .model m => m.toString

/-- The modules `m` imports directly. -/
def importsOf (env : Environment) (m : Name) : Array Name :=
  match env.getModuleIdx? m with
  | some i => (env.header.moduleData[i.toNat]!).imports.map (·.module)
  | none => #[]

/-- The problems with `m`'s imports: each one outside core Lean's prelude (`Init` and its
    submodules) and `allowed`. -/
def importProblems (env : Environment) (m : Name) (allowed : List Name) : Array String :=
  (importsOf env m).toList.eraseDups.toArray.filterMap fun i =>
    if (`Init).isPrefixOf i || allowed.contains i then none
    else some s!"`{m}` imports `{i}` — it imports only core Lean's prelude (`Init`){if allowed.isEmpty then "" else s!" and {showNames allowed.toArray}"}"

/-- A model read declaration by declaration, with Audit's own readouts. -/
def auditModel (m : Name) : MetaM (Array String) := do
  let env ← getEnv
  unless env.header.moduleNames.contains m do
    return #[s!"module `{m}` is not in the environment"]
  let decls := env.constants.toList.filter (fun (n, _) => moduleOf env n == some m)
  let mut problems : Array String := #[]
  for (n, ci) in decls do
    if let .axiomInfo _ := ci then
      problems := problems.push s!"`axiom {userName n}` is declared in `{m}` — a model declares no axiom"
      continue
    let outside ← axiomsOutside n []
    if outside.contains ``sorryAx then
      problems := problems.push s!"`{userName n}` uses `sorry`"
    let rest := outside.filter (· != ``sorryAx)
    if !rest.isEmpty then
      problems := problems.push s!"`{userName n}` depends on {showNames rest} — only {showNames allowedAxioms.toArray} are admitted"
    for e in ← escapes n ci do
      problems := problems.push s!"`{userName n}` in `{m}` {e}"
  return problems

/-- A contract's declarations, its documented judgments' types included, each read for what it
    rests on: only `Audit.allowedAxioms` and the block's documented judgments, as its guarantees
    do. An undocumented axiom is `auditTarget`'s to report. -/
def contractDependencies (c : Name) : MetaM (Array String) := do
  let env ← getEnv
  let decls := env.constants.toList.filter (fun (n, _) => moduleOf env n == some c)
  let mut judgments : List Name := []
  for (n, ci) in decls do
    if let .axiomInfo _ := ci then
      if (← findDocString? env n).isSome then judgments := n :: judgments
  let mut problems : Array String := #[]
  for (n, ci) in decls do
    if let .axiomInfo _ := ci then
      unless judgments.contains n do continue
    let outside ← axiomsOutside n judgments
    if outside.contains ``sorryAx then
      problems := problems.push s!"`{userName n}` uses `sorry`"
    let rest := outside.filter (· != ``sorryAx)
    if !rest.isEmpty then
      problems := problems.push s!"`{userName n}` depends on {showNames rest} — only {showNames allowedAxioms.toArray} and the block's own judgments are admitted"
  return problems

def run : GateUnit → MetaM (Array String)
  | .contract ns c t => do
    let env ← getEnv
    let r ← auditTarget { ns, contract := c, theorems := t, groundsOperations := false }
    return importProblems env c [] ++ importProblems env t [c] ++ r.problems ++
      (← contractDependencies c)
  | .model m => do
    return importProblems (← getEnv) m [] ++ (← auditModel m)

end Gate

open Gate in
unsafe def main (args : List String) : IO UInt32 := do
  let units ← match args.mapM Gate.GateUnit.parse with
    | .ok us => pure us
    | .error e => throw <| IO.userError e
  if units.isEmpty then throw <| IO.userError "gate: no unit named"
  initSearchPath (← findSysroot)
  let ctx : Core.Context := { fileName := "<gate>", fileMap := default, maxHeartbeats := 0 }
  let mut results : Array (Gate.GateUnit × Array String) := #[]
  for u in units do
    let imports := u.modules.toArray.map ({ module := · } : Name → Import)
    enableInitializersExecution
    let env ← importModules imports {} (trustLevel := 1024) (loadExts := true)
    let problems ← (Gate.run u).run' {} {} |>.toIO' ctx { env }
    results := results.push (u, problems)
  let mut failed := false
  for (u, problems) in results do
    if problems.isEmpty then IO.println s!"GATE {u.label}: ok"
    else
      failed := true
      for p in problems do IO.println s!"GATE {u.label}: problem: {p}"
  return if failed then 1 else 0
