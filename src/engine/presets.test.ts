import { describe, expect, it } from "vitest";
import { compile, evaluateAmount } from "./evaluate";
import { PRESETS } from "./presets";
import { Rational } from "./rational";
import { allowedVariables, validate } from "./validate";
import { parse } from "./parser";

const scope = (vars: Record<string, string | number>) =>
  new Map(Object.entries(vars).map(([k, v]) => [k, typeof v === "number" ? Rational.of(v) : Rational.parse(v)]));

const month = (distributable: string, monthNumber = 1, net = "9000") =>
  scope({
    gross: "10000",
    refunds: "200",
    fees: "300",
    taxes: "500",
    net,
    expenses: "1000",
    shared: "250",
    profit: distributable,
    distributable,
    remaining: distributable,
    mrr: "4000",
    month: monthNumber,
    ytd_profit: distributable,
    lifetime_profit: distributable,
  });

const amount = (formula: string, s = month("7750")) => evaluateAmount(compile(formula), s).toFixed(2);
const preset = (key: string) => PRESETS.find((p) => p.key === key)?.formula as string;

describe("SPEC.md presets", () => {
  it("all seven parse and validate", () => {
    expect(PRESETS).toHaveLength(7);
    for (const p of PRESETS) expect(validate(parse(p.formula), allowedVariables(false)), p.label).toEqual([]);
  });

  it("50/50 of profit", () => {
    expect(amount(preset("half"))).toBe("3875.00");
    expect(amount(preset("half"), month("0.01"))).toBe("0.01"); // 0.005 rounds away from zero
    expect(amount(preset("half"), month("0"))).toBe("0.00");
  });

  it("30% of net revenue", () => {
    expect(amount(preset("net30"))).toBe("2700.00");
    expect(amount(preset("net30"), month("0", 1, "1201.66"))).toBe("360.50"); // 360.498, once, at the end
  });

  it("Owner recoups first $500", () => {
    expect(amount(preset("recoup"))).toBe("3625.00"); // (7750 − 500) × 50%
    expect(amount(preset("recoup"), month("400"))).toBe("0.00");
    expect(amount(preset("recoup"), month("500"))).toBe("0.00");
    expect(amount(preset("recoup"), month("501"))).toBe("0.50");
  });

  it("Tiered", () => {
    expect(amount(preset("tiered"))).toBe("2050.00"); // 1500 + 20% × 2750
    expect(amount(preset("tiered"), month("5000"))).toBe("1500.00");
    expect(amount(preset("tiered"), month("4000"))).toBe("1200.00");
  });

  it("Retainer + bonus", () => {
    expect(amount(preset("retainer"))).toBe("975.00");
    expect(amount(preset("retainer"), month("0"))).toBe("200.00"); // the retainer stands in a flat month
  });

  it("Capped", () => {
    expect(amount(preset("capped"))).toBe("2000.00");
    expect(amount(preset("capped"), month("3000"))).toBe("1500.00");
    expect(amount(preset("capped"), month("4000"))).toBe("2000.00");
  });

  it("Drops after year one", () => {
    expect(amount(preset("yearOne"), month("7750", 12))).toBe("3875.00");
    expect(amount(preset("yearOne"), month("7750", 13))).toBe("2325.00");
  });
});
