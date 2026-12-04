import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { variablesUsed, type Node } from "./ast";
import { FormulaError } from "./errors";
import { parse } from "./parser";
import { MAX_FORMULA_LENGTH, tokenize } from "./tokenizer";
import { allowedVariables, validate } from "./validate";

/** A compact S-expression of the tree, to check precedence and shape. */
function sexp(n: Node): string {
  switch (n.type) {
    case "number":
      return n.text;
    case "variable":
      return n.name;
    case "unary":
      return `(${n.op} ${sexp(n.operand)})`;
    case "binary":
      return `(${n.op} ${sexp(n.left)} ${sexp(n.right)})`;
    case "call":
      return `(${n.name} ${n.args.map(sexp).join(" ")})`;
  }
}

function errorOf(source: string): FormulaError {
  try {
    parse(source);
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
  throw new Error(`Expected ${source} to fail`);
}

describe("tokenizer", () => {
  it("splits numbers, percents, names and operators with positions", () => {
    const t = tokenize("net * 30% + max(a, 2.5)");
    expect(t.map((x) => (x.kind === "end" ? "END" : x.kind === "number" ? `${x.text}${x.percent ? "%" : ""}` : x.text))).toEqual([
      "net", "*", "30%", "+", "max", "(", "a", ",", "2.5", ")", "END",
    ]);
    expect(t[2]).toMatchObject({ kind: "number", text: "30", percent: true, start: 6, end: 9 });
  });

  it("rejects characters outside the grammar", () => {
    expect(errorOf("net $ 2").message).toContain('"$"');
    expect(errorOf("net = 2").message).toContain('"=="');
    expect(errorOf("2.").message).toContain("decimal point");
    expect(errorOf("2x").message).toContain("after a number");
    expect(errorOf("net & 2").code).toBe("syntax");
  });

  it("limits formulas to 500 characters", () => {
    const ok = "1" + " + 1".repeat(124); // 497 chars
    expect(ok.length).toBeLessThanOrEqual(MAX_FORMULA_LENGTH);
    expect(() => parse(ok)).not.toThrow();
    const long = "1" + " + 1".repeat(125); // 501 chars
    expect(errorOf(long).code).toBe("too_long");
  });
});

describe("parser", () => {
  it("honours precedence: * / over + -, comparisons, not, and, or", () => {
    expect(sexp(parse("1 + 2 * 3"))).toBe("(+ 1 (* 2 3))");
    expect(sexp(parse("(1 + 2) * 3"))).toBe("(* (+ 1 2) 3)");
    expect(sexp(parse("10 - 4 - 3"))).toBe("(- (- 10 4) 3)");
    expect(sexp(parse("12 / 4 / 3"))).toBe("(/ (/ 12 4) 3)");
    expect(sexp(parse("-2 * 3"))).toBe("(* (- 2) 3)");
    expect(sexp(parse("- -2"))).toBe("(- (- 2))");
    expect(sexp(parse("a < b and c >= d or not e == f"))).toBe("(or (and (< a b) (>= c d)) (not (== e f)))");
    expect(sexp(parse("not a < b"))).toBe("(not (< a b))");
    expect(sexp(parse("if(month <= 12, distributable * 50%, distributable * 30%)"))).toBe(
      "(if (<= month 12) (* distributable 50%) (* distributable 30%))",
    );
    expect(sexp(parse("tier(distributable, 5000, 30%, 20%)"))).toBe("(tier distributable 5000 30% 20%)");
    expect(sexp(parse("max()"))).toBe("(max )");
  });

  it("reads percent literals as hundredths", () => {
    const n = parse("12.5%");
    expect(n.type === "number" && n.value.toString()).toBe("1/8");
    expect(parse("0.5").type === "number" && (parse("0.5") as { value: { toString(): string } }).value.toString()).toBe("1/2");
  });

  it("keeps spans for error underlining", () => {
    const n = parse("net * 30%");
    expect([n.start, n.end]).toEqual([0, 9]);
    const call = parse(" max(a, 1) ");
    expect([call.start, call.end]).toEqual([1, 10]);
  });

  it("reports syntax errors with positions", () => {
    expect(errorOf("")).toMatchObject({ code: "syntax", message: "Formula is empty." });
    expect(errorOf("net *")).toMatchObject({ code: "syntax", message: "Formula ends early." });
    expect(errorOf("net 2")).toMatchObject({ code: "syntax", start: 4, end: 5 });
    expect(errorOf("(net")).toMatchObject({ code: "syntax" });
    expect(errorOf("max(1, 2")).toMatchObject({ code: "syntax" });
    expect(errorOf("1 < 2 < 3").message).toContain("chain");
    expect(errorOf("and 1").message).toContain('"and"');
    expect(errorOf("+1").message).toContain('"+"');
    expect(errorOf("net * * 2").code).toBe("syntax");
  });

  it("never reaches eval or Function — the engine source has neither", () => {
    const dir = new URL("./", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      expect(src, f).not.toMatch(/\beval\s*\(/);
      expect(src, f).not.toMatch(/new\s+Function\b/);
    }
    expect(files.length).toBeGreaterThan(8);
  });
});

describe("validate", () => {
  const company = allowedVariables(false);
  const micro = allowedVariables(true);

  it("accepts every SPEC.md variable and preset", () => {
    const all = "gross + refunds + fees + taxes + net + expenses + shared + profit + distributable + remaining + mrr + month + ytd_profit + lifetime_profit";
    expect(validate(parse(all), company)).toEqual([]);
    expect(validate(parse("received + contributions"), micro)).toEqual([]);
  });

  it("flags unknown names, including micro-only names outside micro mode", () => {
    const errors = validate(parse("revenue * 10% + received"), company);
    expect(errors.map((e) => [e.code, e.message, e.start, e.end])).toEqual([
      ["unknown_name", "Unknown name: revenue", 0, 7],
      ["unknown_name", "Unknown name: received", 16, 24],
    ]);
  });

  it("flags unknown functions and wrong argument counts", () => {
    expect(validate(parse("avg(net, 2)"), company)[0]).toMatchObject({ code: "unknown_function" });
    expect(validate(parse("if(net > 1, 2)"), company)[0]).toMatchObject({ code: "arity", message: "if(cond, a, b) expected." });
    expect(validate(parse("round(net)"), company)[0]).toMatchObject({ code: "arity" });
    expect(validate(parse("clamp(net, 1)"), company)[0]).toMatchObject({ code: "arity" });
    expect(validate(parse("tier(net, 5000, 30%)"), company)[0]).toMatchObject({ code: "arity" });
    expect(validate(parse("tier(net, 5000)"), company)[0]).toMatchObject({ code: "arity" });
    expect(validate(parse("min()"), company)[0]).toMatchObject({ code: "arity" });
    expect(validate(parse("tier(net, 5000, 30%, 20%)"), company)).toEqual([]);
    expect(validate(parse("tier(net, 1000, 10%, 5000, 20%, 30%)"), company)).toEqual([]);
    expect(validate(parse("min(net, profit, 2000)"), company)).toEqual([]);
  });

  it("hints when a function is used like a variable", () => {
    expect(validate(parse("max * 2"), company)[0]?.message).toBe("Unknown name: max (max(a, b, …))");
  });

  it("lists the variables a formula uses, for chips", () => {
    expect(variablesUsed(parse("max(distributable - 500, 0) * 50% + distributable"))).toEqual(["distributable"]);
    expect(variablesUsed(parse("if(month <= 12, net * 50%, remaining)"))).toEqual(["month", "net", "remaining"]);
  });
});
