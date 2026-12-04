import { describe, expect, it } from "vitest";
import { Rational } from "./rational";

const r = (n: number | bigint, d: number | bigint = 1) => Rational.of(n, d);

describe("Rational", () => {
  it("parses decimal text exactly", () => {
    expect(Rational.parse("0.1").add(Rational.parse("0.2")).eq(Rational.parse("0.3"))).toBe(true);
    expect(Rational.parse("12.50").toString()).toBe("25/2");
    expect(Rational.parse("-3.25").toString()).toBe("-13/4");
    expect(Rational.parse("1234567890123456789.01").toFixed(2)).toBe("1234567890123456789.01");
    expect(() => Rational.parse("1e3")).toThrow();
    expect(() => Rational.parse(".5")).toThrow();
  });

  it("normalises sign and gcd", () => {
    expect(r(2, -4).toString()).toBe("-1/2");
    expect(r(6, 3).toString()).toBe("2");
    expect(r(0, 5).toString()).toBe("0");
    expect(() => r(1, 0)).toThrow();
  });

  it("does arithmetic and comparisons without floats", () => {
    expect(r(1, 3).add(r(1, 6)).toString()).toBe("1/2");
    expect(r(1, 3).sub(r(1, 2)).toString()).toBe("-1/6");
    expect(r(2, 3).mul(r(3, 4)).toString()).toBe("1/2");
    expect(r(1, 3).div(r(2, 3)).toString()).toBe("1/2");
    expect(() => r(1).div(r(0))).toThrow();
    expect(r(1, 3).lt(r(1, 2))).toBe(true);
    expect(r(1, 2).cmp(r(2, 4))).toBe(0);
    expect(Rational.min(r(1, 3), r(1, 4)).toString()).toBe("1/4");
    expect(Rational.max(r(1, 3), r(1, 4)).toString()).toBe("1/3");
  });

  it("floors toward minus infinity and keeps the fraction in [0, 1)", () => {
    expect(r(7, 2).floor()).toBe(3n);
    expect(r(-7, 2).floor()).toBe(-4n);
    expect(r(-7, 2).frac().toString()).toBe("1/2");
    expect(r(4).floor()).toBe(4n);
    expect(r(-4).frac().isZero()).toBe(true);
  });

  it("rounds ties away from zero", () => {
    expect(r(5, 2).roundHalfAwayFromZero()).toBe(3n);
    expect(r(-5, 2).roundHalfAwayFromZero()).toBe(-3n);
    expect(r(7, 3).roundHalfAwayFromZero()).toBe(2n);
    expect(Rational.parse("2.345").roundTo(2).toFixed(2)).toBe("2.35");
    expect(Rational.parse("-2.345").roundTo(2).toFixed(2)).toBe("-2.35");
    expect(Rational.parse("2.5").roundTo(0).toFixed(0)).toBe("3");
    expect(r(1, 3).toFixed(4)).toBe("0.3333");
    expect(r(2, 3).toFixed(2)).toBe("0.67");
  });
});
