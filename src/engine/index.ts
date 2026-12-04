/**
 * Ledger split engine — pure TypeScript, no I/O.
 *   formula text → parse → validate → evaluate (exact rationals)
 *   month figures + rules + carried state → computeMonth → allocations in cents
 */
export { variablesUsed, type Node } from "./ast";
export { FormulaError, type FormulaErrorCode } from "./errors";
export { compile, evaluateAmount, evaluateNode, type CompiledFormula, type Scope } from "./evaluate";
export { FUNCTIONS } from "./functions";
export { addMonths, compareMonths, monthKey, monthNumber, monthOf, monthRange, parseMonth, type MonthKey } from "./months";
export { parse } from "./parser";
export { PRESETS, type PresetKey } from "./presets";
export { Rational } from "./rational";
export { allocateExactly, minorToUnits, proRata, unitsToMinor } from "./rounding";
export { isActive, ruleFormula, rulesForMonth, type PercentBasis, type RuleSpec, type RuleVersion } from "./rules";
export {
  computeMonth,
  INITIAL_STATE,
  previewScope,
  resolveRules,
  RuleError,
  runMonths,
  type CarriedState,
  type LossRule,
  type MonthFigures,
  type MonthResult,
  type PartnerAllocation,
  type ProjectSettings,
  type ResolvedRule,
} from "./split";
export { MAX_FORMULA_LENGTH } from "./tokenizer";
export { allowedVariables, BASE_VARIABLES, MICRO_VARIABLES, validate, type VariableName } from "./validate";
