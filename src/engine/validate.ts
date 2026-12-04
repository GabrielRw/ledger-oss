import type { Node } from "./ast";
import { FormulaError } from "./errors";
import { checkArity, FUNCTIONS } from "./functions";

/** SPEC.md → Formula language → Variables. Micro mode adds two. */
export const BASE_VARIABLES = [
  "gross",
  "refunds",
  "fees",
  "taxes",
  "net",
  "expenses",
  "shared",
  "profit",
  "distributable",
  "remaining",
  "mrr",
  "month",
  "ytd_profit",
  "lifetime_profit",
] as const;

export const MICRO_VARIABLES = ["received", "contributions", "available"] as const;

export type VariableName = (typeof BASE_VARIABLES)[number] | (typeof MICRO_VARIABLES)[number];

export function allowedVariables(micro: boolean): ReadonlySet<string> {
  return new Set<string>(micro ? [...BASE_VARIABLES, ...MICRO_VARIABLES] : BASE_VARIABLES);
}

/**
 * Every static problem in a parsed formula: unknown names, unknown functions,
 * wrong argument counts. Returns all of them so the editor can underline each.
 */
export function validate(node: Node, variables: ReadonlySet<string>): FormulaError[] {
  const errors: FormulaError[] = [];
  walk(node);
  return errors;

  function walk(n: Node): void {
    switch (n.type) {
      case "number":
        return;
      case "variable":
        if (!variables.has(n.name)) {
          const hint = FUNCTIONS[n.name] ? ` (${FUNCTIONS[n.name]?.describe})` : "";
          errors.push(new FormulaError("unknown_name", `Unknown name: ${n.name}${hint}`, n.start, n.end));
        }
        return;
      case "unary":
        walk(n.operand);
        return;
      case "binary":
        walk(n.left);
        walk(n.right);
        return;
      case "call":
        try {
          checkArity(n.name, n.args.length, n);
        } catch (e) {
          if (e instanceof FormulaError) errors.push(e);
          else throw e;
        }
        for (const a of n.args) walk(a);
        return;
    }
  }
}
