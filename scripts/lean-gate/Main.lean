import Audit.Check

/-! `gate`: the audit a cc-plugin Lean package runs after `lake build --wfail` (`gate.sh`).
    Each argument is one unit, its fields separated by `:`:

    - `contract:NS:CONTRACT:THEOREMS` — a SKILL.md block's contract and the module proving its
      guarantees, read by epistemic-protocols' `Audit.auditTarget` with no TOOL GROUNDING.
    - `block:CONTRACT` — a SKILL.md block with no Theorems module: every axiom is a documented
      judgment, and every other declaration rests only on `Audit.allowedAxioms` and those judgments.
    - `model:MODULE` — a model with no block: it declares no axiom, and every declaration rests
      only on `Audit.allowedAxioms`.

    In every unit a contract, block or model imports nothing beyond core Lean's prelude, and a
    Theorems module imports only its contract and that prelude. Prints one `GATE` line per
    problem, or one `ok` line per clean unit; exits 1 when any unit has a problem. -/

open Lean Meta Audit

namespace Gate

inductive Unit
  | contract (ns contract theorems : Name)
  | block (contract : Name)
  | model (module : Name)

def Unit.parse (s : String) : Except String Unit :=
  match s.splitOn ":" with
  | ["contract", ns, c, t] => .ok (.contract ns.toName c.toName t.toName)
  | ["block", c] => .ok (.block c.toName)
  | ["model", m] => .ok (.model m.toName)
  | _ => .error s!"gate: unit `{s}` is not contract:NS:CONTRACT:THEOREMS, block:CONTRACT or model:MODULE"

def Unit.modules : Unit → List Name
  | .contract _ c t => [c, t]
  | .block c => [c]
  | .model m => [m]

def Unit.label : Unit → String
  | .contract ns _ _ => ns.toString
  | .block c => c.toString
  | .model m => m.toString

/-- The modules `m` imports directly. -/
def importsOf (env : Environment) (m : Name) : Array Name :=
  match env.getModuleIdx? m with
  | some i => (env.header.moduleData[i.toNat]!).imports.map (·.module)
  | none => #[]

def importProblems (env : Environment) (m : Name) (allowed : List Name) : Array String :=
  (importsOf env m).toList.eraseDups.toArray.filterMap fun i =>
    if allowed.contains i then none
    else some s!"`{m}` imports `{i}` — it imports only {showNames allowed.toArray}"

/-- A block or a model read declaration by declaration, with Audit's own readouts. -/
def auditModule (m : Name) (judgmentsAllowed : Bool) : MetaM (Array String) := do
  let env ← getEnv
  unless env.header.moduleNames.contains m do
    return #[s!"module `{m}` is not in the environment"]
  let decls := env.constants.toList.filter (fun (n, _) => moduleOf env n == some m)
  let mut problems : Array String := #[]
  let mut judgments : List Name := []
  for (n, ci) in decls do
    if let .axiomInfo _ := ci then
      if !judgmentsAllowed then
        problems := problems.push s!"`axiom {n}` is declared in `{m}` — a model declares no axiom"
      else if (← findDocString? env n).isNone then
        problems := problems.push s!"`axiom {n}` has no doc comment — an axiom in the block is a model judgment, and its doc comment says what is judged"
      else judgments := n :: judgments
  for (n, ci) in decls do
    if let .axiomInfo _ := ci then continue
    let outside ← axiomsOutside n judgments
    if outside.contains ``sorryAx then
      problems := problems.push s!"`{userName n}` uses `sorry`"
    let rest := outside.filter (· != ``sorryAx)
    if !rest.isEmpty then
      problems := problems.push s!"`{userName n}` depends on {showNames rest} — only {showNames allowedAxioms.toArray}{if judgmentsAllowed then " and the block's own judgments" else ""} are admitted"
    for e in ← escapes n ci do
      problems := problems.push s!"`{userName n}` in `{m}` {e}"
  return problems

def run : Unit → MetaM (Array String)
  | .contract ns c t => do
    let env ← getEnv
    let r ← auditTarget { ns, contract := c, theorems := t, groundsOperations := false }
    return importProblems env c [`Init] ++ importProblems env t [c, `Init] ++ r.problems
  | .block c => do
    return importProblems (← getEnv) c [`Init] ++ (← auditModule c true)
  | .model m => do
    return importProblems (← getEnv) m [`Init] ++ (← auditModule m false)

end Gate

open Gate in
unsafe def main (args : List String) : IO UInt32 := do
  let units ← match args.mapM Gate.Unit.parse with
    | .ok us => pure us
    | .error e => throw <| IO.userError e
  if units.isEmpty then throw <| IO.userError "gate: no unit named"
  initSearchPath (← findSysroot)
  enableInitializersExecution
  let imports := (units.flatMap Gate.Unit.modules).eraseDups.toArray.map ({ module := · } : Name → Import)
  let env ← importModules imports {} (trustLevel := 1024) (loadExts := true)
  let ctx : Core.Context := { fileName := "<gate>", fileMap := default, maxHeartbeats := 0 }
  let results ← (units.mapM fun u => return (u, ← Gate.run u)).run' {} {} |>.toIO' ctx { env }
  let mut failed := false
  for (u, problems) in results do
    if problems.isEmpty then IO.println s!"GATE {u.label}: ok"
    else
      failed := true
      for p in problems do IO.println s!"GATE {u.label}: problem: {p}"
  return if failed then 1 else 0
