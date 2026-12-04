import { FormulaError } from "./errors";
import { Rational } from "./rational";
import type { Span } from "./ast";

export type Value = Rational | boolean;

type Signature = { min: number; max: number; even?: boolean; describe: string };

/** SPEC.md → Formula language → Functions. */
export const FUNCTIONS: Record<string, Signature> = {
  min: { min: 1, max: Infinity, describe: "min(a, b, …)" },
  max: { min: 1, max: Infinity, describe: "max(a, b, …)" },
  if: { min: 3, max: 3, describe: "if(cond, a, b)" },
  round: { min: 2, max: 2, describe: "round(x, digits)" },
  clamp: { min: 3, max: 3, describe: "clamp(x, lo, hi)" },
  tier: { min: 4, max: Infinity, even: true, describe: "tier(x, limit1, rate1, …, rateN)" },
};

export function checkArity(name: string, count: number, span: Span): void {
  const sig = FUNCTIONS[name];
  if (!sig) throw new FormulaError("unknown_function", `Unknown function: ${name}`, span.start, span.end);
  const bad = count < sig.min || count > sig.max || (sig.even && count % 2 !== 0);
  if (bad) throw new FormulaError("arity", `${sig.describe} expected.`, span.start, span.end);
}

function num(v: Value, span: Span, what: string): Rational {
  if (typeof v === "boolean") throw new FormulaError("type", `${what} must be a number.`, span.start, span.end);
  return v;
}

/** Applies a function to already-evaluated arguments. `if` is lazy and handled by the evaluator. */
export function applyFunction(name: string, args: Value[], spans: Span[], span: Span): Value {
  const argNum = (i: number, what = "Argument") => num(args[i] as Value, spans[i] ?? span, what);
  switch (name) {
    case "min":
      return args.map((_, i) => argNum(i)).reduce((a, b) => Rational.min(a, b));
    case "max":
      return args.map((_, i) => argNum(i)).reduce((a, b) => Rational.max(a, b));
    case "round": {
      const x = argNum(0);
      const digits = argNum(1, "digits");
      if (!digits.isInteger() || digits.isNegative() || digits.num > 12n) {
        throw new FormulaError("invalid_argument", "digits must be a whole number from 0 to 12.", spans[1]?.start ?? span.start, spans[1]?.end ?? span.end);
      }
      return x.roundTo(Number(digits.num));
    }
    case "clamp": {
      const x = argNum(0);
      const lo = argNum(1, "lo");
      const hi = argNum(2, "hi");
      if (lo.gt(hi)) throw new FormulaError("invalid_argument", "lo must not exceed hi.", spans[1]?.start ?? span.start, spans[2]?.end ?? span.end);
      return Rational.min(Rational.max(x, lo), hi);
    }
    case "tier":
      return tier(args.map((_, i) => argNum(i)), spans, span);
    default:
      throw new FormulaError("unknown_function", `Unknown function: ${name}`, span.start, span.end);
  }
}

/**
 * Marginal tiers: tier(x, 5000, 30%, 20%) = 30% of the first 5,000 plus 20%
 * of the rest. Limits must rise; the last rate applies above the last limit.
 */
function tier(values: Rational[], spans: Span[], span: Span): Rational {
  const x = values[0] as Rational;
  const rest = values.slice(1);
  const lastRate = rest[rest.length - 1] as Rational;
  const pairs: [Rational, Rational][] = [];
  for (let i = 0; i + 1 < rest.length; i += 2) pairs.push([rest[i] as Rational, rest[i + 1] as Rational]);

  let prev = Rational.ZERO;
  for (let i = 0; i < pairs.length; i++) {
    const [limit] = pairs[i] as [Rational, Rational];
    if (limit.lte(prev)) {
      const s = spans[1 + 2 * i] ?? span;
      throw new FormulaError("invalid_argument", "Tier limits must rise and start above 0.", s.start, s.end);
    }
    prev = limit;
  }

  let total = Rational.ZERO;
  let floor = Rational.ZERO;
  const base = Rational.max(x, Rational.ZERO);
  for (const [limit, rate] of pairs) {
    const band = Rational.max(Rational.min(base, limit).sub(floor), Rational.ZERO);
    total = total.add(band.mul(rate));
    floor = limit;
  }
  total = total.add(Rational.max(base.sub(floor), Rational.ZERO).mul(lastRate));
  return total;
}
