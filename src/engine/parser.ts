import type { BinaryOp, Node } from "./ast";
import { FormulaError } from "./errors";
import { Rational } from "./rational";
import { tokenize, type Token } from "./tokenizer";

/**
 * Recursive descent over the SPEC.md grammar, lowest precedence first:
 *   or → and → not → comparison (non-associative) → + - → * / → unary - → primary
 * Primary: number [%], variable, function(args), (expr).
 * Nothing else parses. No eval, no Function, no regex-built code.
 */
export function parse(source: string): Node {
  const tokens = tokenize(source);
  let pos = 0;

  const peek = (): Token => tokens[pos] as Token;
  const next = (): Token => tokens[pos++] as Token;
  const isOp = (t: Token, text: string): boolean => t.kind === "op" && t.text === text;
  const isWord = (t: Token, text: string): boolean => t.kind === "ident" && t.text === text;

  function expect(text: string, what: string): Token {
    const t = peek();
    if (!isOp(t, text)) throw new FormulaError("syntax", `${what} expected.`, t.start, t.end);
    return next();
  }

  function parseOr(): Node {
    let left = parseAnd();
    while (isWord(peek(), "or")) {
      next();
      const right = parseAnd();
      left = { type: "binary", op: "or", left, right, start: left.start, end: right.end };
    }
    return left;
  }

  function parseAnd(): Node {
    let left = parseNot();
    while (isWord(peek(), "and")) {
      next();
      const right = parseNot();
      left = { type: "binary", op: "and", left, right, start: left.start, end: right.end };
    }
    return left;
  }

  function parseNot(): Node {
    const t = peek();
    if (isWord(t, "not")) {
      next();
      const operand = parseNot();
      return { type: "unary", op: "not", operand, start: t.start, end: operand.end };
    }
    return parseComparison();
  }

  function parseComparison(): Node {
    const left = parseAdditive();
    const t = peek();
    if (t.kind === "op" && ["<", "<=", ">", ">=", "==", "!="].includes(t.text)) {
      next();
      const right = parseAdditive();
      const after = peek();
      if (after.kind === "op" && ["<", "<=", ">", ">=", "==", "!="].includes(after.text)) {
        throw new FormulaError("syntax", "Comparisons don't chain; use and.", after.start, after.end);
      }
      return { type: "binary", op: t.text as BinaryOp, left, right, start: left.start, end: right.end };
    }
    return left;
  }

  function parseAdditive(): Node {
    let left = parseMultiplicative();
    for (;;) {
      const t = peek();
      if (!(isOp(t, "+") || isOp(t, "-"))) return left;
      next();
      const right = parseMultiplicative();
      left = { type: "binary", op: t.kind === "op" ? (t.text as BinaryOp) : "+", left, right, start: left.start, end: right.end };
    }
  }

  function parseMultiplicative(): Node {
    let left = parseUnary();
    for (;;) {
      const t = peek();
      if (!(isOp(t, "*") || isOp(t, "/"))) return left;
      next();
      const right = parseUnary();
      left = { type: "binary", op: t.kind === "op" ? (t.text as BinaryOp) : "*", left, right, start: left.start, end: right.end };
    }
  }

  function parseUnary(): Node {
    const t = peek();
    if (isOp(t, "-")) {
      next();
      const operand = parseUnary();
      return { type: "unary", op: "-", operand, start: t.start, end: operand.end };
    }
    if (isOp(t, "+")) throw new FormulaError("syntax", 'Unexpected "+".', t.start, t.end);
    return parsePrimary();
  }

  function parsePrimary(): Node {
    const t = next();
    switch (t.kind) {
      case "number": {
        const base = Rational.parse(t.text);
        const value = t.percent ? base.div(Rational.of(100)) : base;
        return { type: "number", value, text: source.slice(t.start, t.end), start: t.start, end: t.end };
      }
      case "ident": {
        if (["and", "or", "not"].includes(t.text)) {
          throw new FormulaError("syntax", `Unexpected "${t.text}".`, t.start, t.end);
        }
        if (isOp(peek(), "(")) {
          next();
          const args: Node[] = [];
          if (!isOp(peek(), ")")) {
            args.push(parseOr());
            while (isOp(peek(), ",")) {
              next();
              args.push(parseOr());
            }
          }
          const close = expect(")", '")"');
          return { type: "call", name: t.text, args, start: t.start, end: close.end };
        }
        return { type: "variable", name: t.text, start: t.start, end: t.end };
      }
      case "op": {
        if (t.text === "(") {
          const inner = parseOr();
          const close = expect(")", '")"');
          return { ...inner, start: t.start, end: close.end };
        }
        throw new FormulaError("syntax", `Unexpected "${t.text}".`, t.start, t.end);
      }
      case "end":
        throw new FormulaError("syntax", "Formula ends early.", t.start, t.end);
    }
  }

  if (peek().kind === "end") throw new FormulaError("syntax", "Formula is empty.", 0, 0);
  const node = parseOr();
  const trailing = peek();
  if (trailing.kind !== "end") {
    const text = trailing.kind === "op" || trailing.kind === "ident" || trailing.kind === "number" ? trailing.text : "";
    throw new FormulaError("syntax", `Unexpected "${text}".`, trailing.start, trailing.end);
  }
  return node;
}
