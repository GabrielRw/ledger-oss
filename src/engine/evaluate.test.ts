import { describe, expect, it } from "vitest";
import { FormulaError } from "./errors";
import { compile, evaluateAmount, evaluateNode, type Scope } from "./evaluate";
import { parse } from "./parser";
import { Rational } from "./rational";

const scope = (vars: Record<string, string | number>): Scope =>
  new Map(Object.entries(vars).map(([k, v]) => [k, typeof v === "number" ? Rational.of(v) : Rational.parse(v)]));

const base = scope({
  gross: "1260",
  refunds: "20",
  fees: "38.34",
  taxes: "0",
  net: "1201.66",
  expenses: "96.66",
  shared: "0",
  profit: "1105",
  distributable: "1105",
  remaining: "1105",
  mrr: "900",
  month: 3,
  ytd_profit: "2500",
  lifetime_profit: "9000",
});

/** Evaluates text and returns a decimal string, or the error. */
function run(text: string, s: Scope = base): string {
  const v = evaluateNode(parse(text), s);
  return typeof v === "boolean" ? String(v) : v.toFixed(4).replace(/\.?0+$/, "");
}

function failure(text: string, s: Scope = base): FormulaError {
  try {
    evaluateAmount(compile(text), s);
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
  throw new Error(`Expected ${text} to fail`);
}

describe("evaluate", () => {
  it("does exact arithmetic: no float drift", () => {
    expect(run("0.1 + 0.2 == 0.3")).toBe("true");
    expect(run("net * 30%")).toBe("360.498");
    expect(run("(1 / 3) * 3 == 1")).toBe("true");
    expect(run("10 / 4")).toBe("2.5");
    expect(run("2 - 3 - 4")).toBe("-5");
    expect(run("-distributable + 5")).toBe("-1100");
  });

  it("compares numbers and combines booleans", () => {
    expect(run("month <= 12")).toBe("true");
    expect(run("month > 12")).toBe("false");
    expect(run("net >= 1201.66 and net != 0")).toBe("true");
    expect(run("net < 0 or profit == 1105")).toBe("true");
    expect(run("not month == 3")).toBe("false");
    expect(run("1 < 2 and 2 < 3 and not 3 < 2")).toBe("true");
  });

  it("short-circuits and/or", () => {
    expect(run("month > 100 and 1 / 0 > 0")).toBe("false");
    expect(run("month > 0 or 1 / 0 > 0")).toBe("true");
  });

  it("refuses to mix numbers and comparisons", () => {
    expect(failure("(net > 0) + 1")).toMatchObject({ code: "type" });
    expect(failure("net and profit")).toMatchObject({ code: "type", message: "and's left side must be a comparison." });
    expect(failure("not net")).toMatchObject({ code: "type" });
    expect(failure("if(net, 1, 2)")).toMatchObject({ code: "type", message: "if's condition must be a comparison." });
    expect(failure("min(net > 0, 1)")).toMatchObject({ code: "type" });
    expect(failure("net > 0")).toMatchObject({ code: "type", message: "A rule must give an amount, not a comparison." });
  });

  it("reports divide by zero at the divisor", () => {
    expect(failure("net / 0")).toMatchObject({ code: "division_by_zero", start: 6, end: 7 });
    expect(failure("net / taxes")).toMatchObject({ code: "division_by_zero" });
  });

  it("rejects results below 0 for a rule", () => {
    expect(failure("distributable - 2000")).toMatchObject({ code: "negative_result", message: "Result below 0." });
    expect(evaluateAmount(compile("distributable - 1105"), base).isZero()).toBe(true);
  });

  it("min, max, clamp, round", () => {
    expect(run("min(distributable * 50%, 2000)")).toBe("552.5");
    expect(run("min(3000, distributable, 2000)")).toBe("1105");
    expect(run("max(distributable - 500, 0) * 50%")).toBe("302.5");
    expect(run("max(distributable - 5000, 0) * 50%")).toBe("0");
    expect(run("clamp(net * 10%, 50, 100)")).toBe("100");
    expect(run("clamp(5, 50, 100)")).toBe("50");
    expect(run("clamp(75, 50, 100)")).toBe("75");
    expect(failure("clamp(1, 100, 50)")).toMatchObject({ code: "invalid_argument" });
    expect(run("round(net * 30%, 2)")).toBe("360.5");
    expect(run("round(net * 30%, 0)")).toBe("360");
    expect(run("round(2.5, 0)")).toBe("3");
    expect(failure("round(net, 2.5)")).toMatchObject({ code: "invalid_argument" });
    expect(failure("round(net, -1)")).toMatchObject({ code: "invalid_argument" });
  });

  it("tier is marginal: 30% of the first 5,000 plus 20% of the rest", () => {
    const s = (x: string) => scope({ distributable: x });
    expect(run("tier(distributable, 5000, 30%, 20%)", s("5000"))).toBe("1500");
    expect(run("tier(distributable, 5000, 30%, 20%)", s("7000"))).toBe("1900");
    expect(run("tier(distributable, 5000, 30%, 20%)", s("1000"))).toBe("300");
    expect(run("tier(distributable, 5000, 30%, 20%)", s("0"))).toBe("0");
    expect(run("tier(distributable, 1000, 10%, 5000, 20%, 30%)", s("7000"))).toBe("1500"); // 100 + 800 + 600
    expect(run("tier(distributable, 1000, 10%, 5000, 20%, 30%)", s("3000"))).toBe("500"); // 100 + 400
    expect(failure("tier(distributable, 5000, 30%, 1000, 20%, 10%)", s("7000"))).toMatchObject({ code: "invalid_argument" });
    expect(failure("tier(distributable, 0, 30%, 20%)", s("7000"))).toMatchObject({ code: "invalid_argument" });
  });

  it("if picks a branch lazily", () => {
    expect(run("if(month <= 12, distributable * 50%, distributable * 30%)")).toBe("552.5");
    expect(run("if(month <= 12, distributable * 50%, distributable * 30%)", scope({ month: 13, distributable: "1105" }))).toBe("331.5");
    expect(run("if(month > 100, 1 / 0, 7)")).toBe("7");
  });

  it("compile catches unknown names before any month runs", () => {
    expect(() => compile("revenue * 10%")).toThrow(FormulaError);
    expect(() => compile("received * 10%")).toThrow(FormulaError);
    expect(() => compile("received * 10%", true)).not.toThrow();
  });
});
