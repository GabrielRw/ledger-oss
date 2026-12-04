import type { Node } from "./ast";
import { FormulaError } from "./errors";
import { applyFunction, checkArity, type Value } from "./functions";
import { parse } from "./parser";
import { Rational } from "./rational";
import { allowedVariables, validate } from "./validate";

/** Variable values in base-currency units (not cents), exact. */
export type Scope = ReadonlyMap<string, Rational>;

function expectNumber(v: Value, node: Node, what: string): Rational {
  if (typeof v === "boolean") throw new FormulaError("type", `${what} must be a number.`, node.start, node.end);
  return v;
}

function expectBoolean(v: Value, node: Node, what: string): boolean {
  if (typeof v !== "boolean") throw new FormulaError("type", `${what} must be a comparison.`, node.start, node.end);
  return v;
}

/** Evaluates a parsed formula. Throws FormulaError; never returns a float. */
export function evaluateNode(node: Node, scope: Scope): Value {
  switch (node.type) {
    case "number":
      return node.value;
    case "variable": {
      const v = scope.get(node.name);
      if (v === undefined) throw new FormulaError("unknown_name", `Unknown name: ${node.name}`, node.start, node.end);
      return v;
    }
    case "unary": {
      if (node.op === "not") return !expectBoolean(evaluateNode(node.operand, scope), node.operand, "not's operand");
      return expectNumber(evaluateNode(node.operand, scope), node.operand, "Negated value").neg();
    }
    case "binary": {
      if (node.op === "and") {
        const l = expectBoolean(evaluateNode(node.left, scope), node.left, "and's left side");
        if (!l) return false;
        return expectBoolean(evaluateNode(node.right, scope), node.right, "and's right side");
      }
      if (node.op === "or") {
        const l = expectBoolean(evaluateNode(node.left, scope), node.left, "or's left side");
        if (l) return true;
        return expectBoolean(evaluateNode(node.right, scope), node.right, "or's right side");
      }
      const l = expectNumber(evaluateNode(node.left, scope), node.left, "Left side");
      const r = expectNumber(evaluateNode(node.right, scope), node.right, "Right side");
      switch (node.op) {
        case "+":
          return l.add(r);
        case "-":
          return l.sub(r);
        case "*":
          return l.mul(r);
        case "/":
          if (r.isZero()) throw new FormulaError("division_by_zero", "Divide by zero.", node.right.start, node.right.end);
          return l.div(r);
        case "<":
          return l.lt(r);
        case "<=":
          return l.lte(r);
        case ">":
          return l.gt(r);
        case ">=":
          return l.gte(r);
        case "==":
          return l.eq(r);
        case "!=":
          return !l.eq(r);
        default:
          throw new FormulaError("syntax", `Unsupported operator ${node.op}.`, node.start, node.end);
      }
    }
    case "call": {
      checkArity(node.name, node.args.length, node);
      if (node.name === "if") {
        const [cond, a, b] = node.args as [Node, Node, Node];
        const c = expectBoolean(evaluateNode(cond, scope), cond, "if's condition");
        return evaluateNode(c ? a : b, scope);
      }
      const args = node.args.map((a) => evaluateNode(a, scope));
      return applyFunction(node.name, args, node.args, node);
    }
  }
}

export type CompiledFormula = { source: string; node: Node };

/** Parse + validate once; reuse across months. Throws the first error found. */
export function compile(source: string, micro = false): CompiledFormula {
  const node = parse(source);
  const errors = validate(node, allowedVariables(micro));
  if (errors[0]) throw errors[0];
  return { source, node };
}

/**
 * A partner's amount for the month, in base-currency units, exact.
 * Comparisons at the top level are errors (a rule must yield an amount),
 * and so is anything below 0 (SPEC.md → Formula language → Result).
 */
export function evaluateAmount(formula: CompiledFormula, scope: Scope): Rational {
  const value = evaluateNode(formula.node, scope);
  if (typeof value === "boolean") {
    throw new FormulaError("type", "A rule must give an amount, not a comparison.", formula.node.start, formula.node.end);
  }
  if (value.isNegative()) {
    throw new FormulaError("negative_result", "Result below 0.", formula.node.start, formula.node.end);
  }
  return value;
}
