/**
 * Exact rational arithmetic on bigint. Formulas compute with these and round
 * once, at the very end (CLAUDE.md → Rules). Never a float anywhere here.
 */

export class Rational {
  readonly num: bigint;
  readonly den: bigint; // always > 0

  private constructor(num: bigint, den: bigint) {
    this.num = num;
    this.den = den;
  }

  static of(num: bigint | number, den: bigint | number = 1n): Rational {
    let n = BigInt(num);
    let d = BigInt(den);
    if (d === 0n) throw new RangeError("Denominator is zero.");
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcd(n < 0n ? -n : n, d);
    return new Rational(n / g, d / g);
  }

  /** Parses "123", "0.5", "12.50", "-3.25" exactly (no exponent, no float). */
  static parse(text: string): Rational {
    const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
    if (!m) throw new SyntaxError(`Not a number: ${text}`);
    const [, sign, whole = "0", frac = ""] = m;
    const n = BigInt(whole + frac);
    const d = 10n ** BigInt(frac.length);
    return Rational.of(sign ? -n : n, d);
  }

  static readonly ZERO = new Rational(0n, 1n);
  static readonly ONE = new Rational(1n, 1n);

  add(o: Rational): Rational {
    return Rational.of(this.num * o.den + o.num * this.den, this.den * o.den);
  }
  sub(o: Rational): Rational {
    return Rational.of(this.num * o.den - o.num * this.den, this.den * o.den);
  }
  mul(o: Rational): Rational {
    return Rational.of(this.num * o.num, this.den * o.den);
  }
  div(o: Rational): Rational {
    if (o.num === 0n) throw new RangeError("Division by zero.");
    return Rational.of(this.num * o.den, this.den * o.num);
  }
  neg(): Rational {
    return new Rational(-this.num, this.den);
  }
  abs(): Rational {
    return this.num < 0n ? this.neg() : this;
  }
  cmp(o: Rational): -1 | 0 | 1 {
    const l = this.num * o.den;
    const r = o.num * this.den;
    return l < r ? -1 : l > r ? 1 : 0;
  }
  eq(o: Rational): boolean {
    return this.cmp(o) === 0;
  }
  lt(o: Rational): boolean {
    return this.cmp(o) < 0;
  }
  lte(o: Rational): boolean {
    return this.cmp(o) <= 0;
  }
  gt(o: Rational): boolean {
    return this.cmp(o) > 0;
  }
  gte(o: Rational): boolean {
    return this.cmp(o) >= 0;
  }
  isZero(): boolean {
    return this.num === 0n;
  }
  isNegative(): boolean {
    return this.num < 0n;
  }
  isInteger(): boolean {
    return this.den === 1n;
  }

  /** Largest integer ≤ this (toward −∞). */
  floor(): bigint {
    const q = this.num / this.den; // truncates toward zero
    return this.num < 0n && this.num % this.den !== 0n ? q - 1n : q;
  }

  /** Fractional part in [0, 1): this − floor(this). */
  frac(): Rational {
    return this.sub(Rational.of(this.floor()));
  }

  /** Nearest integer, ties away from zero. */
  roundHalfAwayFromZero(): bigint {
    const twice = this.num * 2n;
    const sign = this.num < 0n ? -1n : 1n;
    const abs = (twice < 0n ? -twice : twice) + this.den; // |2n| + d
    return sign * (abs / (2n * this.den));
  }

  /** Rounded to `digits` decimals, ties away from zero. */
  roundTo(digits: number): Rational {
    if (!Number.isInteger(digits) || digits < 0 || digits > 20) throw new RangeError("Digits must be 0–20.");
    const scale = 10n ** BigInt(digits);
    const scaled = this.mul(Rational.of(scale));
    return Rational.of(scaled.roundHalfAwayFromZero(), scale);
  }

  static min(a: Rational, b: Rational): Rational {
    return a.lte(b) ? a : b;
  }
  static max(a: Rational, b: Rational): Rational {
    return a.gte(b) ? a : b;
  }

  /** Decimal string with exactly `digits` places (ties away from zero). */
  toFixed(digits: number): string {
    const r = this.roundTo(digits);
    const scale = 10n ** BigInt(digits);
    const scaled = r.mul(Rational.of(scale)).num; // integer
    const neg = scaled < 0n;
    const s = (neg ? -scaled : scaled).toString().padStart(digits + 1, "0");
    const whole = digits === 0 ? s : s.slice(0, -digits);
    const frac = digits === 0 ? "" : "." + s.slice(-digits);
    return (neg ? "-" : "") + whole + frac;
  }

  toString(): string {
    return this.den === 1n ? this.num.toString() : `${this.num}/${this.den}`;
  }
}

function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n ? 1n : a;
}
